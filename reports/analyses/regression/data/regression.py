from pathlib import Path
import sys
ROOT = Path.cwd()
if not (ROOT / 'src').exists():
    ROOT = ROOT.parent
sys.path.insert(0, str(ROOT / 'src'))
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from IPython.display import display, Markdown
from sklearn.dummy import DummyClassifier
from sklearn.model_selection import StratifiedKFold
from us_migration.supervised import (SEED, NET_CLASSES, RATE_CLASSES, configure_plots,
    export_context, figure, prepare_classification, task_rows)
from us_migration.model_evaluation import preparation_samples, matched_test, save_analysis
from us_migration.exports import begin_analysis
from us_migration.model_illustrations import regression_overview
configure_plots()
SOURCE = ROOT / 'data/processed/analysis_county_year.parquet'
counties, X, thresholds = prepare_classification(pd.read_parquet(SOURCE))
BUNDLE = begin_analysis(ROOT, 'regression')
OUT = BUNDLE / 'data'
context = export_context(BUNDLE, SOURCE, counties, thresholds)
cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
summary = {'context': context, 'tasks': {}}
regression_overview(BUNDLE)

import json
import hashlib
metro_file = ROOT/'docs/county-metro-2023.csv'
crosswalk = pd.read_csv(metro_file, dtype={'county_fips': str})
membership = counties[['county_fips']].merge(crosswalk, how='left', validate='one_to_one')
assert membership.metro.isin([0, 1]).all() and membership.county_fips.equals(counties.county_fips)
context['metro_crosswalk_sha256'] = hashlib.sha256(metro_file.read_bytes()).hexdigest()
context['metro_source'] = json.loads((ROOT/'docs/county-metro-2023-provenance.json').read_text())
affordability = pd.DataFrame({
    'annual_rent_pct_income': 1200 * counties.median_gross_rent / counties.median_household_income,
    'value_income_multiple': counties.median_home_value / counties.median_household_income,
    'metro': membership.metro})
affordability['metro_rent'] = affordability.metro * affordability.annual_rent_pct_income
affordability['metro_value'] = affordability.metro * affordability.value_income_multiple
rates = [f'{o}_individuals_per_1000' for o in ['net','inflow','outflow']]
summary['samples'] = preparation_samples(counties, X, BUNDLE, affordability.join(counties[rates]))
display(pd.crosstab(membership.area_type, counties.classification_split))
display(counties[['county_fips', *rates]].join(affordability).head())

from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.metrics import root_mean_squared_error, r2_score
from sklearn.model_selection import GridSearchCV, KFold, cross_val_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

def tune_logistic(frame, target):
    pipeline = make_pipeline(StandardScaler(), LogisticRegression(solver='lbfgs', max_iter=2000))
    search = GridSearchCV(pipeline, {'logisticregression__C': [0.01, 0.1, 1, 10, 100]},
        cv=cv, scoring={'macro_f1': 'f1_macro', 'accuracy': 'accuracy'}, refit='macro_f1')
    search.fit(frame, target)
    table = pd.DataFrame(search.cv_results_)
    values = table.loc[search.best_index_]
    choice = dict(C=float(search.best_params_['logisticregression__C']),
                  macro_f1=float(values.mean_test_macro_f1), accuracy=float(values.mean_test_accuracy))
    return search.best_estimator_, table.filter(regex='^param_|^split|^mean_test'), choice

for outcome in ['inflow', 'outflow', 'net']:
    train, test, y, truth = task_rows(counties, X, outcome)
    choices = {}
    for group, frame in [('full', train), ('reduced', train.drop(columns=['median_age','bachelors_plus_pct']))]:
        fitted, folds, choices[group] = tune_logistic(frame, y)
        folds.to_csv(OUT/f'{outcome}-{group}-folds.csv', index=False)
        if group == 'full':
            model = fitted
    baseline = DummyClassifier(strategy='most_frequent').fit(train, y)
    classes = NET_CLASSES if outcome == 'net' else RATE_CLASSES
    result = matched_test(model, baseline, test, truth, classes, counties, BUNDLE,
                          outcome, 'naive-bayes', ROOT, context)
    result.update(choices=choices, cv_gain=choices['full']['macro_f1']-choices['reduced']['macro_f1'])
    summary['tasks'][outcome] = result
    scaler, classifier = model.steps[0][1], model.steps[1][1]
    coefficients = classifier.coef_ / scaler.scale_
    labels = classifier.classes_ if outcome != 'net' else classifier.classes_[1:]
    coef = pd.DataFrame(coefficients, index=labels, columns=train.columns)
    coef['intercept'] = classifier.intercept_ - coefficients @ scaler.mean_
    coef.to_csv(OUT/f'{outcome}-coefficients.csv', index_label='score_class')
    if outcome == 'net':
        sign = 1 if labels[0] == 'Net inflow' else -1
        summary['age_odds'] = float(np.exp(sign * 5 * coef.iloc[0]['median_age']))
        summary['education_odds'] = float(np.exp(sign * 5 * coef.iloc[0]['bachelors_plus_pct']))
    display(pd.DataFrame(choices).T)
    print(outcome, result['accuracy'], result['reference'], result['reference_accuracy'],
          'difference in correct classifications:', result['difference_correct'])
display(Markdown(f"Holding the other predictors fixed, five years higher median age multiplies the "
                 f"fitted odds of net inflow by **{summary['age_odds']:.3f}**. A five-percentage-point "
                 f"higher share with a bachelor’s degree or above multiplies the odds by "
                 f"**{summary['education_odds']:.3f}**."))

from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import KBinsDiscretizer
from us_migration.supervised import metrics

nb_folder = ROOT / 'reports/analyses/classification/naive-bayes/data'
summary['naive_bayes'] = {}
comparison_rows = []
for outcome in ['inflow', 'outflow', 'net']:
    tuning = pd.read_csv(nb_folder / f'{outcome}-tuning.csv').sort_values(
        ['mean_test_score', 'alpha'], ascending=False)
    display(Markdown(f'### {outcome.title()} smoothing selection'))
    display(tuning[['alpha', 'mean_test_score']].rename(
        columns={'mean_test_score': 'Mean validation macro-F1'}))
    alpha = float(tuning.iloc[0]['alpha'])
    nb_model = Pipeline([
        ('bins', KBinsDiscretizer(n_bins=5, encode='onehot', strategy='quantile',
                                  quantile_method='linear', subsample=None)),
        ('nb', MultinomialNB(alpha=alpha, fit_prior=True)),
    ])
    train, test, y, truth = task_rows(counties, X, outcome)
    nb_model.fit(train, y)
    nb_predictions = nb_model.predict(test)
    paired = pd.read_csv(OUT / f'{outcome}-predictions.csv', dtype={'county_fips': str}).set_index('county_fips')
    paired = paired.loc[counties.loc[test.index, 'county_fips']]
    np.testing.assert_array_equal(nb_predictions, paired.reference_prediction)
    nb_scores = metrics(truth, nb_predictions, NET_CLASSES if outcome == 'net' else RATE_CLASSES)
    summary['naive_bayes'][outcome] = {
        'alpha': alpha, 'tuning': tuning[['alpha', 'mean_test_score']].to_dict('records'),
        'model': nb_scores}
    for name, scores in [('Naive Bayes', nb_scores), ('Logistic regression', summary['tasks'][outcome]['model'])]:
        comparison_rows.append({'Outcome': outcome, 'Model': name, 'Correct': np.trace(scores['confusion']),
                                'Test counties': len(truth), 'Accuracy': scores['accuracy'], 'Macro-F1': scores['macro_f1']})

display(pd.DataFrame(comparison_rows).set_index(['Outcome', 'Model']))

summary['linear'] = {}
train = counties.classification_split.eq('train')
test = ~train
kf = KFold(n_splits=5, shuffle=True, random_state=SEED)
for outcome in ['net', 'inflow', 'outflow']:
    target = counties[outcome+'_individuals_per_1000']
    validations = {}
    for name, frame in [('common', affordability.iloc[:, :3]), ('interaction', affordability)]:
        validations[name] = (-cross_val_score(LinearRegression(), frame.loc[train], target[train],
            scoring='neg_root_mean_squared_error', cv=kf)).tolist()
    model = LinearRegression().fit(affordability.loc[train], target[train])
    prediction = model.predict(affordability.loc[test])
    rows = counties.loc[test, ['county_fips','county_name']].assign(actual=target[test], predicted=prediction)
    rows.to_csv(OUT/f'{outcome}-rate-predictions.csv', index=False)
    coef = dict(zip(affordability.columns, model.coef_))
    summary['linear'][outcome] = dict(
        rmse=root_mean_squared_error(rows.actual, rows.predicted), r2=r2_score(rows.actual, rows.predicted),
        rent_slope=coef['annual_rent_pct_income'], rent_interaction=coef['metro_rent'],
        value_slope=coef['value_income_multiple'], value_interaction=coef['metro_value'],
        coefficients=dict(coef, intercept=model.intercept_), validation_rmse=validations)
    fig, ax = plt.subplots(figsize=(6.5, 4.5))
    ax.scatter(rows.actual, rows.predicted, alpha=.5, s=16)
    limits = [rows[['actual','predicted']].min().min(), rows[['actual','predicted']].max().max()]
    ax.plot(limits, limits, '--', color='#293d36', label='Exact prediction')
    ax.set(xlabel='Actual individuals per 1,000', ylabel='Predicted individuals per 1,000',
           title=f'{outcome.title()} migration · held-out counties', xlim=limits, ylim=limits)
    ax.legend()
    figure(fig, BUNDLE, f'{outcome}-rate-fit')
display(pd.DataFrame(summary['linear']).T[['rmse', 'r2']])

coefs = pd.DataFrame({outcome: fit['coefficients'] for outcome, fit in summary['linear'].items()}).T
coefs.index.name = 'Migration outcome'
display(coefs[['annual_rent_pct_income', 'metro_rent', 'value_income_multiple', 'metro_value']].round(4))
slopes = pd.DataFrame({
    'Nonmetro rent': coefs.annual_rent_pct_income,
    'Metro rent': coefs.annual_rent_pct_income + coefs.metro_rent,
    'Nonmetro value': coefs.value_income_multiple,
    'Metro value': coefs.value_income_multiple + coefs.metro_value})
display(slopes.round(3))

net = slopes.loc['net']
display(Markdown(
    f"**Worked example for net migration.** At a fixed home-value multiple, raising rent share "
    f"from 18% to 19% changes the fitted rate by {net['Nonmetro rent']:+.3f} in nonmetro counties "
    f"and {net['Metro rent']:+.3f} in metro counties. Holding rent share at 18% and raising the "
    f"home-value multiple from 3 to 4 changes it by {net['Nonmetro value']:+.3f} in nonmetro "
    f"counties and {net['Metro value']:+.3f} in metro counties, in individuals per 1,000 residents."))

# Use the same training-county interquartile change for both metro groups.
quartiles = affordability.loc[train, ['annual_rent_pct_income', 'value_income_multiple']].quantile([0.25, 0.75])
iqr = quartiles.loc[0.75] - quartiles.loc[0.25]
summary['affordability_iqr'] = iqr.to_dict()
display(Markdown(f"Across training counties, the middle 50% spans **{iqr.annual_rent_pct_income:.2f} "
                 f"percentage points** of rent share and **{iqr.value_income_multiple:.2f} multiples** "
                 f"of home value to income. Multiplying each one-point slope by its corresponding span "
                 f"gives the fitted rate changes below."))
display(slopes.mul([iqr.annual_rent_pct_income, iqr.annual_rent_pct_income,
                    iqr.value_income_multiple, iqr.value_income_multiple], axis='columns').round(2))

save_analysis(ROOT, BUNDLE, 'regression', summary)
