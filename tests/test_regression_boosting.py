"""Verify published comparisons against the held-out county-level evidence."""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from scipy.special import expit, softmax
from sklearn.metrics import confusion_matrix, f1_score, r2_score, root_mean_squared_error

DATA = Path(__file__).resolve().parents[1]/'website/data'


def counties_csv(path):
    data = pd.read_csv(path, dtype={'county_fips': str}).set_index('county_fips')
    assert data.index.is_unique
    return data


@pytest.mark.parametrize('topic', ['regression', 'adaboost'])
def test_matched_classifications(topic):
    folder = DATA/topic
    summary = json.loads((folder/f'{topic}.json').read_text())
    samples = counties_csv(folder/'modeling-data.csv')
    train = samples.loc[samples.classification_split.eq('train')]
    test = samples.loc[samples.classification_split.eq('test')]
    assert len(train) == 2440 and len(test) == 610 and train.index.intersection(test.index).empty
    assert train.net_class.eq('Balanced').sum() == 8
    assert test.net_class.value_counts().to_dict() == {'Net inflow': 352, 'Net outflow': 258}
    for outcome, task in summary['tasks'].items():
        rows = counties_csv(folder/f'{outcome}-predictions.csv').sort_index()
        pd.testing.assert_series_equal(rows.actual, test[outcome+'_class'].sort_index(), check_names=False)
        method = 'decision-trees' if topic == 'adaboost' else 'naive-bayes'
        published = json.loads((DATA/'classification'/f'{method}.json').read_text())['tasks'][outcome]
        part3 = counties_csv(DATA/'classification'/(published['result_prefix']+'-predictions.csv')).sort_index()
        pd.testing.assert_series_equal(rows.reference_prediction, part3.predicted, check_names=False)
        if topic == 'adaboost':
            assert task['reference'] == 'Decision tree'
            assert 'baseline' not in rows and 'baseline' not in task
            assert task['reference_macro_f1'] == pytest.approx(
                f1_score(rows.actual, part3.predicted, average='macro'))
        classes = task['model']['classes']
        np.testing.assert_array_equal(confusion_matrix(rows.actual, rows.predicted, labels=classes),
                                      task['model']['confusion'])
        correct = rows.actual.eq(rows.predicted)
        prior = rows.actual.eq(rows.reference_prediction)
        if topic == 'regression':
            nb = summary['naive_bayes'][outcome]
            assert task['reference'] == 'Naive Bayes'
            assert nb['alpha'] == max(nb['tuning'], key=lambda r: (r['mean_test_score'], r['alpha']))['alpha']
            assert nb['model']['accuracy'] == pytest.approx(rows.actual.eq(rows.reference_prediction).mean())
            assert nb['model']['macro_f1'] == pytest.approx(
                f1_score(rows.actual, rows.reference_prediction, average='macro'))
            assert 'tree_comparison' not in task
            assert 'decision_tree_prediction' not in rows
        assert correct.mean() == pytest.approx(task['accuracy'])
        assert prior.mean() == pytest.approx(task['reference_accuracy'])
        assert correct.sum()-prior.sum() == task['difference_correct']
        assert f1_score(rows.actual, rows.predicted, average='macro') == pytest.approx(task['model']['macro_f1'])
        probs = rows[['probability_'+c.lower().replace(' ', '_') for c in classes]]
        np.testing.assert_allclose(probs.sum(axis=1), 1)
        predicted_indices = pd.Index(classes).get_indexer(rows.predicted)
        assert (predicted_indices >= 0).all()
        np.testing.assert_allclose(probs.to_numpy()[np.arange(len(rows)), predicted_indices], probs.max(axis=1))
        if topic == 'regression':
            coefficients = pd.read_csv(folder/f'{outcome}-coefficients.csv', index_col='score_class')
            intercept = coefficients.pop('intercept')
            scores = test.loc[rows.index, coefficients.columns] @ coefficients.T + intercept
            score_classes = coefficients.index
            expected = expit(scores) if len(score_classes) == 1 else softmax(scores.to_numpy(), axis=1)
            columns = ['probability_'+c.lower().replace(' ', '_') for c in score_classes]
            np.testing.assert_allclose(rows[columns], expected)


def test_affordability_rates_and_net_odds():
    folder = DATA/'regression'
    summary = json.loads((folder/'regression.json').read_text())
    data = counties_csv(folder/'modeling-data.csv')
    for predictor, span in summary['affordability_iqr'].items():
        train = data.loc[data.classification_split.eq('train'), predictor]
        assert span == pytest.approx(train.quantile(.75) - train.quantile(.25))
    test = data.loc[data.classification_split.eq('test')].sort_index()
    assert len(test) == 610 and test.metro.sum() == 233
    for outcome, task in summary['linear'].items():
        rows = counties_csv(folder/f'{outcome}-rate-predictions.csv').sort_index()
        pd.testing.assert_series_equal(rows.actual, test[outcome+'_individuals_per_1000'], check_names=False)
        assert root_mean_squared_error(rows.actual, rows.predicted) == pytest.approx(task['rmse'])
        assert r2_score(rows.actual, rows.predicted) == pytest.approx(task['r2'])
        coefficients = dict(task['coefficients'])
        prediction = coefficients.pop('intercept') + test[list(coefficients)] @ pd.Series(coefficients)
        np.testing.assert_allclose(prediction, rows.predicted)
    coef = pd.read_csv(folder/'net-coefficients.csv').iloc[0]
    orientation = 1 if coef.score_class == 'Net inflow' else -1
    assert np.exp(orientation*5*coef.median_age) == pytest.approx(summary['age_odds'])
    assert np.exp(orientation*5*coef.bachelors_plus_pct) == pytest.approx(summary['education_odds'])

