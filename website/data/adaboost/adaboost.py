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
from sklearn.model_selection import StratifiedKFold
from us_migration.supervised import (SEED, NET_CLASSES, RATE_CLASSES, configure_plots,
    export_context, figure, prepare_classification, task_rows)
from us_migration.model_evaluation import preparation_samples, matched_test, save_analysis
from us_migration.exports import begin_analysis
from us_migration.model_illustrations import adaboost_overview
configure_plots()
SOURCE = ROOT / 'data/processed/analysis_county_year.parquet'
counties, X, thresholds = prepare_classification(pd.read_parquet(SOURCE))
BUNDLE = begin_analysis(ROOT, 'adaboost')
OUT = BUNDLE / 'data'
context = export_context(BUNDLE, SOURCE, counties, thresholds)
cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
summary = {'context': context, 'tasks': {}}
adaboost_overview(BUNDLE)

summary['samples'] = preparation_samples(counties, X, BUNDLE)
display(counties[['county_fips', 'population', 'declarations']].join(
    X[['log10_population', 'log1p_incidents']]).head())
display(counties.groupby(['classification_split', 'net_class']).size())

from sklearn.ensemble import AdaBoostClassifier
from sklearn.tree import DecisionTreeClassifier
from us_migration.model_evaluation import stage_scores

def ensemble(rate, rounds):
    return AdaBoostClassifier(estimator=DecisionTreeClassifier(max_depth=1),
                              learning_rate=rate, n_estimators=rounds, random_state=SEED)

environment = ['log1p_incidents', 'precipitation_inches', 'temperature_f']
def tune_boost(frame, target):
    values = frame.to_numpy()
    scores = []
    for rate in [0.1, 0.5, 1.0]:
        for fold, (train, valid) in enumerate(cv.split(values, target), 1):
            fitted = ensemble(rate, 200).fit(values[train], target.iloc[train])
            for rounds, accuracy, macro_f1 in stage_scores(fitted, values[valid], target.iloc[valid]):
                scores.append((rate, rounds, fold, accuracy, macro_f1))
    folds = pd.DataFrame(scores, columns=['rate', 'rounds', 'fold', 'accuracy', 'macro_f1'])
    grouped = folds.groupby(['rate', 'rounds']).agg(accuracy=('accuracy', 'mean'),
        macro_f1=('macro_f1', 'mean'), folds=('fold', 'count')).reset_index()
    candidates = grouped.loc[grouped.folds.eq(cv.n_splits)]
    best = candidates.sort_values(['macro_f1', 'rounds', 'rate'], ascending=[False, True, True]).iloc[0]
    return folds, candidates, best

for outcome in ['outflow', 'net', 'inflow']:
    train, test, y, truth = task_rows(counties, X, outcome)
    choices = {}
    for group, frame in [('full', train), ('reduced', train.drop(columns=environment))]:
        folds, stages, best = tune_boost(frame, y)
        folds.to_csv(OUT/f'{outcome}-{group}-folds.csv', index=False)
        stages.to_csv(OUT/f'{outcome}-{group}-stages.csv', index=False)
        choices[group] = dict(rate=float(best.rate), rounds=int(best.rounds),
                              macro_f1=float(best.macro_f1), accuracy=float(best.accuracy))
        if group == 'full':
            fig, ax = plt.subplots(figsize=(8, 3.6))
            for rate, curve in stages.groupby('rate'):
                ax.plot(curve.rounds, curve.accuracy, label=f'Learning rate {rate:g}')
            ax.scatter(best.rounds, best.accuracy, marker='*', s=140, color='#293d36',
                       label='Selected by macro-F1', zorder=3)
            ax.set(xlabel='Boosting rounds', ylabel='Mean validation accuracy', title=outcome.title())
            ax.legend()
            figure(fig, BUNDLE, f'{outcome}-validation')
    chosen = choices['full']
    model = ensemble(chosen['rate'], chosen['rounds']).fit(train, y)
    classes = NET_CLASSES if outcome == 'net' else RATE_CLASSES
    result = matched_test(model, None, test, truth, classes, counties, BUNDLE,
                          outcome, 'decision-trees', ROOT, context)
    result.update(choices=choices, fitted_rounds=len(model.estimators_),
                  cv_gain=chosen['macro_f1']-choices['reduced']['macro_f1'])
    summary['tasks'][outcome] = result
    if outcome == 'outflow':
        counts = sorted(counties.loc[train.index, 'declarations'].unique())
        high = model.classes_.tolist().index('High')
        summary['incident_profile'] = [
            {'incidents': int(count), 'probability': float(model.predict_proba(
                train.assign(log1p_incidents=np.log1p(count)))[:, high].mean())}
            for count in counts]
    display(pd.DataFrame(choices).T)
    print(f"{outcome}: adding incidents and weather changed validation macro-F1 by {result['cv_gain']:+.3f}.")

comparisons = []
for outcome, label in [('inflow', 'Inflow intensity'), ('outflow', 'Outflow intensity'), ('net', 'Net direction')]:
    task = summary['tasks'][outcome]
    correct = int(np.trace(task['model']['confusion']))
    comparisons.append({
        'Outcome': label, 'Test counties': task['test_count'],
        'Tree correct': correct - task['difference_correct'], 'AdaBoost correct': correct,
        'Additional correct': task['difference_correct'], 'Tree accuracy': task['reference_accuracy'],
        'AdaBoost accuracy': task['accuracy'], 'Tree macro-F1': task['reference_macro_f1'],
        'AdaBoost macro-F1': task['model']['macro_f1'],
    })
display(pd.DataFrame(comparisons).set_index('Outcome').style.format({
    'Tree accuracy': '{:.1%}', 'AdaBoost accuracy': '{:.1%}',
    'Tree macro-F1': '{:.3f}', 'AdaBoost macro-F1': '{:.3f}',
}))

save_analysis(ROOT, BUNDLE, 'adaboost', summary)
