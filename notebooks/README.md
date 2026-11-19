# Notebooks

Notebook names identify topics. Reading order follows the research story; execution follows input dependencies.

| Notebook | Question and input | Result owner |
| --- | --- | --- |
| [Data cleaning](data_cleaning.ipynb) | Combine verified source snapshots and supplements while retaining uncertainty | Processed analysis dataset and cleaning diagnostics |
| [Exploration](exploration.ipynb) | Describe movement and characteristic associations in the validated panel | `exploration` |
| [Clustering](clustering.ipynb) | Compare independent characteristic and migration groupings in 2023 | `clustering` |
| [PCA](pca.ipynb) | Summarize characteristic variation and subsequent migration associations | `pca` |
| [Naive Bayes](naive_bayes.ipynb) | Classify inflow intensity, outflow intensity and net direction in the shared 2023 split | `classification/naive-bayes` |
| [Decision trees](decision_trees.ipynb) | Fit and inspect decision trees for the same three outcomes | `classification/decision-trees` |
| [Regression](regression.ipynb) | Q4 age and education in migration classification, worked Naive Bayes comparisons for all three outcomes, and Q6 metro and nonmetro affordability slope calculations | `regression` |
| [AdaBoost](adaboost.ipynb) | Q5 contribution of FEMA incidents and annual weather to migration classification | `adaboost` |

After cleaning creates `data/processed/analysis_county_year.parquet`, exploration, clustering, PCA, Naive Bayes, and decision trees can run independently. Regression and AdaBoost use saved Part 3 classifications to compare held-out predictions for the same counties. Refresh Naive Bayes and decision trees first when the source data or split changes. Regression also uses the July 2023 county metro delineation.

Reusable implementations live in the Python modules. Notebooks keep the reasoning, parameter choices, estimator fitting, intermediate examples, checks, and measured conclusions visible. Follow the [manual Jupyter workflow](../docs/workflow.md#3-execute-and-inspect-the-notebooks), then [package the affected topic](../docs/workflow.md#incremental-website-export).

Results are staged under ignored interim storage and finalized under `reports/analyses/<topic>/` only after the notebook completes its results and calls the export helper. In clustering, PCA, Naive Bayes and decision trees, `src/us_migration/analysis_exports.py` owns the final packaging implementation. A one-line call before Conclusions has Jupyter source-hiding metadata and input-removal tags for supporting renderers; viewers that ignore this metadata show only the call. Inspect and save the executed notebook. Numerical evidence is tracked; generated figures remain local and are copied into the website for publication.
