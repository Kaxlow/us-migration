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
from us_migration.model_illustrations import gradient_overview
from us_migration.boosting_comparison import tuning_partition, validation_samples, validation_plot, paired_counts
from us_migration.model_evaluation import save_analysis
configure_plots()
source = ROOT / 'data/processed/analysis_county_year.parquet'
counties, X, thresholds = prepare_classification(pd.read_parquet(source))
bundle = begin_analysis(ROOT, 'gradient_boosting')
context = export_context(bundle, source, counties, thresholds)
summary = {'context': context, 'tasks': {}}
gradient_overview(bundle)

partition = tuning_partition(counties)
summary['samples'] = validation_samples(counties, X, bundle, partition)
classes = {'inflow': RATE_CLASSES, 'outflow': RATE_CLASSES, 'net': NET_CLASSES}
display(X.head())
display(pd.crosstab(partition, counties.net_class))
display(pd.DataFrame(thresholds, index=['Lower cutoff', 'Upper cutoff']))

from sklearn.ensemble import GradientBoostingClassifier

def make_model(rate, depth, rounds):
    return GradientBoostingClassifier(loss='log_loss', learning_rate=rate,
                                     max_depth=depth, n_estimators=rounds, random_state=SEED)

def tune(frame, target, valid, valid_target):
    rows = []
    for rate in [0.03, 0.1]:
        for depth in [1, 3]:
            fitted = make_model(rate, depth, 150).fit(frame, target)
            for rounds, predicted in enumerate(fitted.staged_predict(valid), 1):
                rows.append((rate, depth, rounds, np.mean(predicted == valid_target)))
    curves = pd.DataFrame(rows, columns=['rate', 'depth', 'rounds', 'accuracy'])
    return curves, curves

settings = {}
for outcome, labels in classes.items():
    raw = counties[outcome+'_class']
    target = raw
    eligible = raw.isin(labels)
    fit = eligible & partition.eq('fit')
    valid = eligible & partition.eq('validation')
    curves, candidates = tune(X.loc[fit], target.loc[fit], X.loc[valid], target.loc[valid])
    best = candidates.sort_values(['accuracy', 'rounds', 'depth', 'rate'],
                                  ascending=[False, True, True, True]).iloc[0]
    chosen = dict(rate=float(best.rate), depth=int(best.depth), rounds=int(best.rounds),
                  accuracy=float(best.accuracy), fit_count=int(fit.sum()), valid_count=int(valid.sum()))
    settings[outcome] = chosen
    curves.to_csv(bundle/'data'/f'{outcome}-validation.csv', index=False)
    validation_plot(curves, chosen, bundle, outcome, error=True)
display(pd.DataFrame(settings).T)

from us_migration.boosting_comparison import rate_comparison
from sklearn.ensemble import GradientBoostingRegressor

regressor = GradientBoostingRegressor(learning_rate=0.05, max_depth=3, random_state=SEED)
summary['rates'] = rate_comparison(counties, X, partition, regressor, bundle)

for outcome, labels in classes.items():
    raw = counties[outcome+'_class']
    train = raw.isin(labels) & counties.classification_split.eq('train')
    test = raw.isin(labels) & counties.classification_split.eq('test')
    chosen = settings[outcome]
    model = make_model(chosen['rate'], chosen['depth'], chosen['rounds'])
    model.fit(X.loc[train], raw.loc[train])
    result = evaluate(model, None, X.loc[test], raw.loc[test], labels, counties, bundle, outcome)
    summary['tasks'][outcome] = dict(result, selected=chosen, test_count=int(test.sum()))
    print(f"{outcome}: {result['model']['accuracy']:.2%} accuracy on {test.sum()} held-out counties.")

references = {'AdaBoost': 'adaboost'}
summary['comparison'] = paired_counts(ROOT, bundle, counties, context, classes, references, 'Gradient boosting')
counts = pd.DataFrame(summary['comparison']).T
display(counts)
display(counts.div([summary['tasks'][o]['test_count'] for o in counts.columns], axis='columns').style.format('{:.2%}'))

rates = pd.DataFrame(summary['rates']['scores'])
display(rates.loc[rates.omitted.eq('Full'), ['outcome', 'rmse', 'r2', 'baseline_rmse']].round(3))
display(rates.loc[rates.omitted.ne('Full')].pivot(index='omitted', columns='outcome', values='delta_rmse').round(3))

save_analysis(ROOT, bundle, 'gradient_boosting', summary)
