from pathlib import Path
import sys
ROOT = Path.cwd()
if not (ROOT / 'src').exists():
    ROOT = ROOT.parent
sys.path.insert(0, str(ROOT / 'src'))
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from IPython.display import display
from us_migration.exports import begin_analysis
from us_migration.supervised import (SEED, RATE_CLASSES, NET_CLASSES, configure_plots,
    prepare_classification, export_context, evaluate, figure)
from us_migration.model_illustrations import xgboost_penalty
from us_migration.boosting_comparison import tuning_partition, validation_samples, validation_plot, paired_counts
from us_migration.model_evaluation import save_analysis
configure_plots()
source = ROOT / 'data/processed/analysis_county_year.parquet'
counties, X, thresholds = prepare_classification(pd.read_parquet(source))
bundle = begin_analysis(ROOT, 'xgboost')
context = export_context(bundle, source, counties, thresholds)
summary = {'context': context, 'tasks': {}}
xgboost_penalty(bundle)

from xgboost import XGBClassifier, __version__ as xgb_version
summary['xgboost_version'] = xgb_version

def make_model(rate, depth, rounds, *, patience=None, multiclass=False):
    loss = 'mlogloss' if multiclass else 'logloss'
    error = 'merror' if multiclass else 'error'
    return XGBClassifier(n_estimators=rounds, learning_rate=rate, max_depth=depth,
                         gamma=0.2, reg_lambda=1, tree_method='hist', random_state=SEED,
                         n_jobs=2, eval_metric=[error, loss], early_stopping_rounds=patience)

def tune(frame, target, valid, valid_target):
    multi = target.nunique() > 2
    rows, eligible = [], []
    for rate in [0.03, 0.1]:
        for depth in [2, 4]:
            model = make_model(rate, depth, 400, patience=20, multiclass=multi)
            model.fit(frame, target, eval_set=[(valid, valid_target)], verbose=False)
            history = model.evals_result()['validation_0']
            losses = history['mlogloss' if multi else 'logloss']
            errors = history['merror' if multi else 'error']
            for rounds, (loss, error) in enumerate(zip(losses, errors), 1):
                rows.append((rate, depth, rounds, 1-error, loss))
                if rounds == model.best_iteration + 1:
                    eligible.append(rows[-1])
    columns = ['rate', 'depth', 'rounds', 'accuracy', 'log_loss']
    return pd.DataFrame(rows, columns=columns), pd.DataFrame(eligible, columns=columns)

classes = {'inflow': RATE_CLASSES, 'outflow': RATE_CLASSES, 'net': NET_CLASSES}
encodings = {outcome: {label: i for i, label in enumerate(labels)}
             for outcome, labels in classes.items()}
summary['encodings'] = encodings
partition = tuning_partition(counties)

def tune_outcome(outcome):
    raw = counties[outcome+'_class']
    target = raw.map(encodings[outcome])
    eligible = raw.isin(classes[outcome])
    fit = eligible & partition.eq('fit')
    valid = eligible & partition.eq('validation')
    curves, candidates = tune(X.loc[fit], target.loc[fit].astype(int), X.loc[valid], target.loc[valid].astype(int))
    best = candidates.sort_values(['accuracy', 'rounds', 'depth', 'rate'],
                                  ascending=[False, True, True, True]).iloc[0]
    chosen = dict(rate=float(best.rate), depth=int(best.depth), rounds=int(best.rounds),
                  accuracy=float(best.accuracy), fit_count=int(fit.sum()), valid_count=int(valid.sum()))
    return curves, chosen

# Use the net-direction tuning run for both the overview and the comparison below.
net_curves, net_choice = tune_outcome('net')
trace = net_curves.loc[net_curves.rate.eq(net_choice['rate']) & net_curves.depth.eq(net_choice['depth'])]
minimum = trace.loc[trace.log_loss.idxmin()]
fig, ax = plt.subplots(figsize=(8, 3.8))
ax.plot(trace.rounds, trace.log_loss, color='#3d7067')
ax.scatter(minimum.rounds, minimum.log_loss, color='#965030', label='Best validation loss', zorder=3)
ax.axvspan(minimum.rounds, trace.rounds.max(), alpha=.15, color='#965030', label='Rounds after minimum')
ax.set(title='When to stop adding trees · net direction', xlabel='Boosting rounds', ylabel='Validation log loss')
ax.legend()
figure(fig, bundle, 'early-stopping')

summary['samples'] = validation_samples(counties, X, bundle, partition)
display(pd.DataFrame([(o, label, i) for o, mapping in encodings.items()
                      for label, i in mapping.items()], columns=['Outcome', 'Label', 'Code']))
display(X.head())
display(pd.crosstab(partition, counties.net_class))
display(pd.DataFrame(thresholds, index=['Lower cutoff', 'Upper cutoff']))

settings = {}
for outcome in classes:
    curves, chosen = (net_curves, net_choice) if outcome == 'net' else tune_outcome(outcome)
    settings[outcome] = chosen
    curves.to_csv(bundle/'data'/f'{outcome}-validation.csv', index=False)
    validation_plot(curves, chosen, bundle, outcome)
display(pd.DataFrame(settings).T)

from us_migration.boosting_comparison import rate_comparison
from xgboost import XGBRegressor

regressor = XGBRegressor(objective='reg:squarederror', learning_rate=0.05, max_depth=3,
                         tree_method='hist', n_jobs=2, random_state=SEED)
summary['rates'] = rate_comparison(counties, X, partition, regressor, bundle)

for outcome, labels in classes.items():
    raw = counties[outcome+'_class']
    train = raw.isin(labels) & counties.classification_split.eq('train')
    test = raw.isin(labels) & counties.classification_split.eq('test')
    chosen = settings[outcome]
    model = make_model(chosen['rate'], chosen['depth'], chosen['rounds'], multiclass=len(labels) > 2)
    model.fit(X.loc[train], raw.loc[train].map(encodings[outcome]).astype(int))
    result = evaluate(model, None, X.loc[test], raw.loc[test], labels, counties, bundle, outcome, encoded=True)
    summary['tasks'][outcome] = dict(result, selected=chosen, test_count=int(test.sum()))
    summary['tasks'][outcome]['importance'] = dict(zip(X.columns, model.feature_importances_.astype(float)))
    print(f"{outcome}: {result['model']['accuracy']:.2%} accuracy on {test.sum()} held-out counties.")

importance = pd.DataFrame({o: t['importance'] for o, t in summary['tasks'].items()})
importance.index = context['feature_labels']
ax = importance.sort_values('net').plot.barh(figsize=(9, 6), color=['#528477', '#bc825d', '#414f67'])
ax.set(title='Which county measurements contributed to splits?', xlabel='Normalized average gain', ylabel='')
figure(ax.figure, bundle, 'feature-importance')
display(importance.round(3))

references = {'Naive Bayes': 'classification/naive-bayes',
              'Decision tree': 'classification/decision-trees', 'Logistic regression': 'regression',
              'AdaBoost': 'adaboost', 'Gradient boosting': 'gradient_boosting'}
summary['comparison'] = paired_counts(ROOT, bundle, counties, context, classes, references, 'XGBoost')
counts = pd.DataFrame(summary['comparison']).T
display(counts)
display(counts.div([summary['tasks'][o]['test_count'] for o in counts.columns], axis='columns').style.format('{:.2%}'))

rates = pd.DataFrame(summary['rates']['scores'])
display(rates.loc[rates.omitted.eq('Full'), ['outcome', 'rmse', 'r2', 'baseline_rmse']].round(3))
display(rates.loc[rates.omitted.ne('Full')].pivot(index='omitted', columns='outcome', values='delta_rmse').round(3))

save_analysis(ROOT, bundle, 'xgboost', summary)
