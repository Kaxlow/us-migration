"""Matched Part 3 comparisons, validation summaries and reproducible notebook exports."""
import hashlib
import json
import re

import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, f1_score

from .exports import finish_analysis, markdown_subsections, notebook_conclusions, write_json
from .supervised import evaluate, sample


def preparation_samples(counties, predictors, bundle, extra=None):
    """Show source fields, labeled model inputs and the county keys used for each split."""
    labels = ['inflow_class', 'outflow_class', 'net_class']
    raw = counties[['county_fips', 'population', 'declarations', 'median_age',
                    'bachelors_plus_pct', 'classification_split', *labels]].copy()
    inputs = pd.concat([counties[['county_fips']], predictors, counties[labels]], axis=1)
    if extra is not None:
        inputs = inputs.join(extra)
    samples = [sample(raw, bundle, 'labeled-source')]
    for split in ['train', 'test']:
        rows = inputs.loc[counties.classification_split.eq(split)]
        samples.append(sample(rows, bundle, split + '-sample'))
    inputs.assign(classification_split=counties.classification_split).to_csv(
        bundle/'data'/'modeling-data.csv', index=False)
    return samples


def verified_predictions(root, topic, outcome, context, counties, actual):
    """Validate the source, split, labels and checksum of a county-keyed reference."""
    folder = root/'reports/analyses'/topic/'data'
    old = json.loads((folder/'context.json').read_text())
    for key in ['input_sha256', 'features', 'thresholds', 'seed', 'split_counts']:
        if context[key] != old[key]:
            raise ValueError(f'{topic} context mismatch: {key}')
    profiles = pd.read_csv(folder/'county-profiles.csv', dtype={'county_fips': str})
    columns = ['classification_split', 'inflow_class', 'outflow_class', 'net_class']
    pd.testing.assert_frame_equal(profiles.set_index('county_fips')[columns].sort_index(),
                                  counties.set_index('county_fips')[columns].sort_index(),
                                  check_dtype=False)
    source = folder/f'{outcome}-predictions.csv'
    manifest = json.loads((folder.parent/'manifest.json').read_text())['files']
    if hashlib.sha256(source.read_bytes()).hexdigest() != manifest['data/'+source.name]:
        raise ValueError(f'{topic} prediction checksum mismatch')
    prior = pd.read_csv(source, dtype={'county_fips': str}).set_index('county_fips')
    pd.testing.assert_series_equal(actual.actual.sort_index(), prior.actual.sort_index())
    return prior.predicted


def reference_predictions(root, reference_topic, outcome, context, counties, actual):
    return verified_predictions(root, 'classification/'+reference_topic, outcome,
                                context, counties, actual)


def matched_test(model, baseline, xt, yt, classes, counties, bundle, outcome,
                 reference_topic, root, context):
    """Check the saved Part 3 source, split and labels before pairing final predictions."""
    scores = evaluate(model, baseline, xt, yt, classes, counties, bundle, outcome)
    path = bundle/'data'/f'{outcome}-predictions.csv'
    actual = pd.read_csv(path, dtype={'county_fips': str}).set_index('county_fips')
    reference = {'decision-trees': 'Decision tree', 'naive-bayes': 'Naive Bayes'}[reference_topic]
    actual['reference_prediction'] = reference_predictions(root, reference_topic, outcome, context, counties, actual)
    actual.to_csv(path)
    n_correct = int(actual.actual.eq(actual.predicted).sum())
    ref_correct = int(actual.actual.eq(actual.reference_prediction).sum())
    return dict(scores, accuracy=scores['model']['accuracy'], reference=reference,
                reference_accuracy=accuracy_score(actual.actual, actual.reference_prediction),
                reference_macro_f1=f1_score(actual.actual, actual.reference_prediction, labels=classes, average='macro'),
                difference_correct=n_correct-ref_correct, test_count=len(actual))


def stage_scores(model, frame, target):
    """One confusion matrix per round in estimator class order, including rare classes."""
    truth = np.searchsorted(model.classes_, target)
    size = len(model.classes_)
    for rounds, prediction in enumerate(model.staged_predict(frame), 1):
        pred = np.searchsorted(model.classes_, prediction)
        mat = np.bincount(size*truth+pred, minlength=size*size).reshape(size, size)
        f1 = 2*mat.diagonal() / (mat.sum(axis=0)+mat.sum(axis=1))
        yield rounds, mat.trace()/len(frame), f1.mean()


def save_analysis(root, bundle, topic, summary):
    """Make the downloadable Python match the executable cells in the source notebook."""
    notebook = json.loads((root/'notebooks'/f'{topic}.ipynb').read_text(encoding='utf-8'))
    source = '\n\n'.join(''.join(cell['source']) for cell in notebook['cells']
                          if cell['cell_type'] == 'code')
    filename = 'fit_xgboost.py' if topic == 'xgboost' else f'{topic}.py'
    (bundle/'data'/filename).write_text(source+'\n', encoding='utf-8')
    if topic in {'gradient_boosting', 'xgboost'}:
        markdown = '\n\n'.join(''.join(cell['source']) for cell in notebook['cells']
                               if cell['cell_type'] == 'markdown')
        sections = {}
        for block in re.split(r'^## ', markdown, flags=re.MULTILINE)[1:]:
            title, _, body = block.partition('\n')
            if title == 'Code':
                sections[title] = markdown_subsections(body)
            elif title in {'Overview', 'Data Prep', 'Results'}:
                sections[title] = body.partition('\n### ')[0].strip().split('\n\n')
        summary['narrative'] = sections
    summary['conclusion_sections'] = notebook_conclusions(root, topic)
    write_json(bundle/'data'/f'{topic}.json', summary)
    finish_analysis(root, topic, bundle)

