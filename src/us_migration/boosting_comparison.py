"""Shared county splits, validation plots and paired counts for the two boosting notebooks."""
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import r2_score, root_mean_squared_error
from sklearn.model_selection import train_test_split

from .model_evaluation import verified_predictions
from .supervised import SEED, figure, sample


RATE_GROUPS = {
    'Economic': ['log10_income', 'poverty_pct', 'unemployment_pct'],
    'Housing': ['log10_home_value', 'log10_rent', 'vacancy_pct', 'homeownership_pct'],
    'Demographic': ['log10_population', 'median_age', 'bachelors_plus_pct'],
    'Environmental': ['log1p_incidents', 'precipitation_inches', 'temperature_f'],
}


def rate_comparison(counties, predictors, partition, estimator, bundle):
    """Compare continuous rates and drop-one-group refits on the shared county split."""
    columns = [column for group in RATE_GROUPS.values() for column in group]
    if sorted(columns) != sorted(predictors.columns):
        raise ValueError('Each predictor must belong to exactly one factor group')
    fit, valid = partition.eq('fit'), partition.eq('validation')
    train, test = counties.classification_split.eq('train'), partition.eq('test')
    scores, predictions = [], []
    for outcome in ['net', 'inflow', 'outflow']:
        target = counties[outcome + '_individuals_per_1000']
        actual = target.loc[test]
        rows = counties.loc[test, ['county_fips']].assign(outcome=outcome, actual=actual,
                                                          training_mean=target.loc[train].mean())
        baseline_rmse = root_mean_squared_error(actual, rows.training_mean)
        for omitted, excluded in {'Full': [], **RATE_GROUPS}.items():
            frame = predictors.drop(columns=excluded)
            candidates = []
            for rounds in [75, 200]:
                model = clone(estimator).set_params(n_estimators=rounds)
                model.fit(frame.loc[fit], target.loc[fit])
                error = root_mean_squared_error(target.loc[valid], model.predict(frame.loc[valid]))
                candidates.append((error, rounds))
            validation_rmse, rounds = min(candidates)
            model = clone(estimator).set_params(n_estimators=rounds).fit(frame.loc[train], target.loc[train])
            predicted = model.predict(frame.loc[test])
            rmse = root_mean_squared_error(actual, predicted)
            if omitted == 'Full':
                full_rmse = rmse
            rows[omitted] = predicted
            scores.append(dict(outcome=outcome, omitted=omitted, rounds=rounds,
                               validation_rmse=float(validation_rmse), rmse=float(rmse),
                               r2=float(r2_score(actual, predicted)), delta_rmse=float(rmse-full_rmse),
                               baseline_rmse=float(baseline_rmse)))
        predictions.append(rows)
    pd.concat(predictions).to_csv(bundle/'data'/'rate-predictions.csv', index=False)
    pd.DataFrame(scores).to_csv(bundle/'data'/'rate-scores.csv', index=False)
    return {'groups': RATE_GROUPS, 'scores': scores, 'test_count': int(test.sum())}


def tuning_partition(counties):
    partition = counties.classification_split.copy()
    fit, validation = train_test_split(partition.index[partition.eq('train')],
                                       test_size=.2, random_state=SEED)
    partition.loc[fit] = 'fit'
    partition.loc[validation] = 'validation'
    return partition


def validation_samples(counties, predictors, bundle, partition):
    labels = counties[['inflow_class', 'outflow_class', 'net_class']]
    rows = pd.concat([counties[['county_fips']], predictors, labels,
                      counties.classification_split, partition.rename('tuning_partition')], axis=1)
    rows.to_csv(bundle/'data'/'modeling-data.csv', index=False)
    columns = ['county_fips', 'median_age', 'homeownership_pct', *labels.columns]
    samples = [sample(rows[columns], bundle, 'labeled-sample')]
    for name in ['fit', 'validation', 'test']:
        samples.append(sample(rows.loc[partition.eq(name), columns], bundle, name+'-sample'))
    return samples


def validation_plot(curves, chosen, bundle, outcome, error=False):
    fig, ax = plt.subplots(figsize=(8, 4.1))
    ax.set_prop_cycle(color=['#005A9C', '#B94700', '#00724F', '#882E72'],
                      linestyle=['-', '--', '-.', ':'])
    for (rate, depth), rows in curves.groupby(['rate', 'depth']):
        values = 1 - rows.accuracy if error else rows.accuracy
        ax.plot(rows.rounds, values, linewidth=2, label=f'Rate {rate:g}, depth {depth}')
    ax.scatter(chosen['rounds'], 1-chosen['accuracy'] if error else chosen['accuracy'],
               marker='*', s=160, color='black', zorder=4, label='Selected')
    ax.set(title=outcome.title()+' · validation counties', xlabel='Boosting rounds',
           ylabel='Validation error' if error else 'Validation accuracy')
    ax.legend(fontsize=8, ncol=2)
    figure(fig, bundle, outcome+'-validation')


def paired_counts(root, bundle, counties, context, outcomes, references, model_name):
    counts = {name: {} for name in [*references, model_name]}
    for outcome in outcomes:
        rows = pd.read_csv(bundle/'data'/f'{outcome}-predictions.csv',
                           dtype={'county_fips': str}).set_index('county_fips')
        if not rows.index.is_unique:
            raise ValueError(f'Duplicate county in {outcome} test predictions')
        for name, topic in references.items():
            prior = verified_predictions(root, topic, outcome, context, counties, rows)
            counts[name][outcome] = int(rows.actual.eq(prior.reindex(rows.index)).sum())
        counts[model_name][outcome] = int(rows.actual.eq(rows.predicted).sum())
    return counts
