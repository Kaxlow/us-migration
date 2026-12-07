"""Check split isolation, validation choices and every published paired comparison."""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from sklearn.metrics import confusion_matrix

DATA = Path(__file__).resolve().parents[1]/'website/data'


@pytest.mark.parametrize('topic', ['gradient_boosting', 'xgboost'])
def test_published_notebook_overview(topic):
    source = (DATA.parents[1]/'notebooks'/f'{topic}.ipynb').read_bytes()
    assert source == (DATA/topic/f'{topic}.ipynb').read_bytes()
    cells = json.loads(source)['cells']
    overview = next(c for c in cells if c['cell_type'] == 'code')
    assert len([o for o in overview['outputs'] if 'image/png' in o.get('data', {})]) == 2
    bundle = json.loads((DATA/topic/f'{topic}.json').read_text())
    narrative = bundle['narrative']
    markdown = '\n\n'.join(''.join(c['source']) for c in cells if c['cell_type'] == 'markdown')
    for title in ['Overview', 'Data Prep', 'Results']:
        assert '## '+title+'\n\n'+'\n\n'.join(narrative[title]) in markdown
    tasks = ['Classification of migration intensity and direction', 'Regression for migration rates']
    for title, sections in [('Code', narrative['Code']), ('Conclusions', bundle['conclusion_sections'])]:
        assert [s['title'] for s in sections] == tasks
        body = '\n\n'.join('### '+s['title']+'\n\n'+'\n\n'.join(s['paragraphs']) for s in sections)
        assert ('## '+title+'\n\n'+body) in markdown
    code = '\n'.join(''.join(c['source']) for c in cells).split('## Code\n', 1)[1].split('## Results\n', 1)[0]
    classifiers, regressors = code.split('### '+tasks[1])
    assert 'settings[outcome] = chosen' in classifiers
    assert "summary['rates'] = rate_comparison(" in regressors


def read_rows(path):
    rows = pd.read_csv(path, dtype={'county_fips': str}).set_index('county_fips')
    assert rows.index.is_unique
    return rows


@pytest.mark.parametrize('topic', ['gradient_boosting', 'xgboost'])
def test_rate_scores_against_county_predictions(topic):
    folder = DATA/topic
    bundle = json.loads((folder/f'{topic}.json').read_text())
    rates = bundle['rates']
    features = [column for group in rates['groups'].values() for column in group]
    assert sorted(features) == sorted(bundle['context']['features'])
    assert json.loads((DATA/'findings.json').read_text())[topic]['rates'] == rates
    profiles = read_rows(folder/'county-profiles.csv')
    train = profiles.classification_split.eq('train')
    predictions = pd.read_csv(folder/'rate-predictions.csv', dtype={'county_fips': str})
    assert len(predictions) == rates['test_count'] * 3
    scores = pd.DataFrame(rates['scores']).set_index(['outcome', 'omitted'])
    assert len(scores) == 3 * (1 + len(rates['groups']))
    for outcome in ['net', 'inflow', 'outflow']:
        obs = predictions.loc[predictions.outcome.eq(outcome)].set_index('county_fips')
        target = profiles[outcome + '_individuals_per_1000']
        pd.testing.assert_series_equal(obs.actual, target[~train], check_names=False)
        np.testing.assert_allclose(obs.training_mean, target[train].mean())
        full_rmse = np.sqrt(np.mean((obs.actual - obs.Full)**2))
        for variant in ['Full', *rates['groups']]:
            row = scores.loc[(outcome, variant)]
            mse = np.mean((obs.actual - obs[variant])**2)
            assert row.rmse == pytest.approx(np.sqrt(mse))
            assert row.r2 == pytest.approx(1 - mse/obs.actual.var(ddof=0))
            assert row.delta_rmse == pytest.approx(np.sqrt(mse) - full_rmse, abs=1e-6)
            assert row.baseline_rmse == pytest.approx(np.sqrt(np.mean((obs.actual-obs.training_mean)**2)))


@pytest.mark.parametrize('topic', ['gradient_boosting', 'xgboost'])
def test_validation_and_held_out_comparison(topic):
    folder = DATA/topic
    bundle = json.loads((folder/f'{topic}.json').read_text())
    rows = read_rows(folder/'modeling-data.csv')
    assert rows.tuning_partition.value_counts().to_dict() == {'fit': 1952, 'validation': 488, 'test': 610}
    pd.testing.assert_series_equal(rows.classification_split, read_rows(DATA/'adaboost/modeling-data.csv').classification_split)
    assert rows.tuning_partition.eq('test').equals(rows.classification_split.eq('test'))
    paths = {'AdaBoost':'adaboost', 'Gradient boosting':'gradient_boosting',
             'XGBoost':'xgboost', 'Logistic regression':'regression'}
    expected = set(paths) | {'Naive Bayes','Decision tree'} if topic == 'xgboost' else {'AdaBoost','Gradient boosting'}
    assert set(bundle['comparison']) == expected
    for outcome, task in bundle['tasks'].items():
        curves = pd.read_csv(folder/f'{outcome}-validation.csv')
        groups = curves.groupby(['rate', 'depth'])
        assert len(groups) == 4
        if topic == 'xgboost':
            candidates = curves.loc[groups.log_loss.idxmin()]
            for _, series in groups:
                best = series.loc[series.log_loss.idxmin()]
                assert series.rounds.max() == min(400, best.rounds + 20)
        else:
            candidates = curves
            assert (groups.rounds.max() == 150).all()
        best = candidates.sort_values(['accuracy','rounds','depth','rate'],
                                      ascending=[False,True,True,True]).iloc[0]
        for key in ['rounds','depth','rate','accuracy']:
            assert task['selected'][key] == pytest.approx(best[key])
        truth = rows.loc[rows.classification_split.eq('test'), outcome+'_class']
        for name, scores in bundle['comparison'].items():
            if name in paths:
                path = DATA/paths[name]/f'{outcome}-predictions.csv'
            else:
                method = 'naive-bayes' if name == 'Naive Bayes' else 'decision-trees'
                prior = json.loads((DATA/'classification'/f'{method}.json').read_text())
                path = DATA/'classification'/(prior['tasks'][outcome]['result_prefix']+'-predictions.csv')
            predictions = read_rows(path).sort_index()
            pd.testing.assert_series_equal(predictions.actual, truth.sort_index(), check_names=False)
            assert scores[outcome] == predictions.actual.eq(predictions.predicted).sum()
        final = read_rows(folder/f'{outcome}-predictions.csv')
        matrix = confusion_matrix(final.actual, final.predicted, labels=task['model']['classes'])
        np.testing.assert_array_equal(matrix, task['model']['confusion'])
        assert task['model']['accuracy'] == pytest.approx(matrix.trace()/matrix.sum())
