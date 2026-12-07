"""Small, reproducible teaching examples for the regression and boosting chapters."""

import matplotlib.pyplot as plt
import numpy as np
from scipy.special import expit, softmax
from sklearn.ensemble import AdaBoostClassifier
from sklearn.linear_model import LinearRegression
from sklearn.tree import DecisionTreeClassifier

from .supervised import figure


TEAL = "#3d7067"
RUST = "#965030"
INK = "#293d36"
SAND = "#f8f3e8"


def gradient_overview(bundle):
    """Trace one update numerically and show how a classifier's correction changes."""
    from sklearn.tree import DecisionTreeRegressor
    x = np.arange(1, 7)
    observed = np.array([2, 1, 3, 6, 8, 10])
    current = np.full(6, observed.mean())
    correction = DecisionTreeRegressor(max_depth=1).fit(x[:, None], observed-current)
    fig, ax = plt.subplots(figsize=(8, 3.8))
    ax.scatter(x, observed, label='Observed value', color=INK)
    ax.plot(x, current, ':', label='Starting prediction', color=INK)
    for rate, color, style in [(.5, '#005A9C', '--'), (1, '#B94700', '-')]:
        ax.step(x, current+rate*correction.predict(x[:, None]), where='mid',
                color=color, linestyle=style, linewidth=2, label=f'Start + {rate:g} × tree')
    ax.set(title='One small tree updates six predictions', xlabel='Illustrative input',
           ylabel='Prediction under squared error')
    ax.legend()
    figure(fig, bundle, 'running-sum')
    p = np.linspace(0, 1, 101)
    fig, ax = plt.subplots(figsize=(8, 3.8))
    ax.plot(p, 1-p, label='County had net inflow (y = 1)', color=TEAL)
    ax.plot(p, -p, label='County had net outflow (y = 0)', color=RUST)
    ax.axhline(0, color=INK, lw=.8)
    ax.set(title='Confident mistakes call for larger corrections',
           xlabel='Current probability of net inflow', ylabel='Negative gradient (y − p)')
    ax.legend()
    figure(fig, bundle, 'negative-gradient')


def xgboost_penalty(bundle):
    weight = np.linspace(-2, 2, 121)
    fig, ax = plt.subplots(figsize=(8, 3.8))
    for leaves, color, style in [(2, '#005A9C', '-'), (4, '#B94700', '--')]:
        ax.plot(weight, .2*leaves + .5*weight**2, color=color, linestyle=style,
                linewidth=2, label=f'{leaves} leaves')
    ax.set(title='Extra leaves and larger updates both carry a cost',
           xlabel='Weight of one leaf (other weights fixed at zero)', ylabel='Tree penalty')
    ax.legend(title='γ = 0.2, λ = 1')
    figure(fig, bundle, 'tree-penalty')


def regression_overview(bundle):
    """Illustrate a continuous response and the two classifier decision rules."""
    rent_share = np.array([14, 18, 21, 24, 28, 32])
    net_rate = np.array([-6, -1, -3, 4, 3, 9])
    line = LinearRegression().fit(rent_share[:, None], net_rate)
    expected = line.predict(rent_share[:, None])
    fig, ax = plt.subplots(figsize=(8, 4))
    ax.scatter(rent_share, net_rate, s=65, color=INK, label="Observed net rate", zorder=3)
    ax.plot(rent_share, expected, color=TEAL, label="Least-squares fitted rate")
    i = 2
    ax.plot([rent_share[i]] * 2, [expected[i], net_rate[i]], "--", color=RUST, lw=2)
    ax.scatter(rent_share[i], expected[i], color=TEAL, zorder=3)
    ax.annotate("Residual = observed − fitted",
                (rent_share[i], (expected[i] + net_rate[i]) / 2),
                xytext=(24, -5), arrowprops={"arrowstyle": "->", "color": RUST})
    ax.axhline(0, color="#bbae90", lw=0.8, zorder=0)
    ax.set(title="Fitted net migration rates for six example counties",
           xlabel="Annual median rent as a share of median household income (%)",
           ylabel="Net migrants per 1,000 residents")
    ax.legend(frameon=False, loc="upper left")
    figure(fig, bundle, "regression-line")

    fig, (binary, multi) = plt.subplots(1, 2, figsize=(10, 4.3))
    score = np.linspace(-5, 5, 250)
    binary.plot(score, expit(score), lw=2.5, color=TEAL)
    binary.axhline(0.5, color=RUST, ls="--", lw=1)
    binary.axvline(0, color=RUST, ls="--", lw=1)
    binary.scatter(0, 0.5, color=INK, zorder=3)
    binary.text(-4.8, 0.40, "Net outflow")
    binary.text(1.7, 0.58, "Net inflow")
    binary.set(title="Two classes · sigmoid", xlabel="Score oriented toward net inflow",
               ylabel="Probability of net inflow", ylim=(0, 1))
    multi_scores = np.array([-0.8, 0.1, 1.2])
    probs = softmax(multi_scores)
    bars = multi.bar(["Low", "Medium", "High"], probs, color=["#cabfa7", "#94b3a4", TEAL])
    for bar, s, p in zip(bars, multi_scores, probs):
        multi.text(bar.get_x() + bar.get_width() / 2, p + 0.025,
                   f"{p:.0%}\nscore {s:+.1f}", ha="center")
    multi.set(title="Three classes · softmax", xlabel="Inflow intensity class for one county",
              ylabel="Class probability", ylim=(0, 1))
    fig.suptitle("How probabilities become migration classes", fontsize=13)
    figure(fig, bundle, "regression-probabilities")


def _box(ax, x, y, label):
    ax.text(x, y, label, ha="center", va="center", fontsize=10,
            bbox={"boxstyle": "round,pad=0.45", "facecolor": SAND, "edgecolor": TEAL})


def _arrow(ax, start, end):
    ax.annotate("", xy=end, xytext=start,
                arrowprops={"arrowstyle": "-|>", "color": TEAL, "linewidth": 1.3})


def adaboost_overview(bundle):
    """Contrast ensemble construction, then trace an actual three-stump binary fit."""
    fig, (bagging, boosting) = plt.subplots(1, 2, figsize=(11, 4.2))
    for ax in (bagging, boosting):
        ax.set(xlim=(0, 1), ylim=(0, 1))
        ax.axis("off")
    bagging.set_title("Bagging · trees fit independently")
    _box(bagging, 0.5, 0.88, "Draw bootstrap samples")
    for x, label in zip((0.15, 0.5, 0.85), ("A", "B", "C")):
        _arrow(bagging, (0.5, 0.79), (x, 0.60))
        _box(bagging, x, 0.51, f"Sample {label}\nTree {label}")
        _arrow(bagging, (x, 0.40), (0.5, 0.21))
    _box(bagging, 0.5, 0.12, "Combine tree predictions")
    boosting.set_title("AdaBoost · stumps fit in sequence")
    for i, (x, label) in enumerate(zip((0.15, 0.5, 0.85), ("1", "2", "3"))):
        _box(boosting, x, 0.56, f"Stump {label}")
        if i < 2:
            _arrow(boosting, (x + 0.115, 0.56), (x + 0.235, 0.56))
        _arrow(boosting, (x, 0.47), (0.5, 0.21))
    boosting.text(0.5, 0.88, "After each round, give missed rows\nmore weight in the next fit.",
                  ha="center", va="center")
    _box(boosting, 0.5, 0.12, "Combine votes weighted by α")
    figure(fig, bundle, "adaboost-ensembles")

    x = np.arange(1, 6).reshape(-1, 1)
    y = np.array([-1, 1, -1, 1, 1])
    model = AdaBoostClassifier(estimator=DecisionTreeClassifier(max_depth=1),
                               n_estimators=3, learning_rate=1, random_state=42).fit(x, y)
    weights = np.ones(len(y)) / len(y)
    weights_by_round = []
    rules = []
    for stump, alpha in zip(model.estimators_, model.estimator_weights_):
        weights_by_round.append(weights.copy())
        predictions = stump.predict(x)
        wrong = predictions != y
        error = weights[wrong].sum()
        cut = stump.tree_.threshold[0]
        rules.append([f"x ≤ {cut:g}", f"{predictions[0]:+d} / {predictions[-1]:+d}",
                      ", ".join(map(str, x[wrong, 0])), f"{error:.3f}", f"{alpha:.2f}"])
        weights[wrong] *= np.exp(alpha)
        weights /= weights.sum()

    fig, (history, trace) = plt.subplots(2, 1, figsize=(8.4, 6), height_ratios=[1.3, 1])
    rows = np.arange(1, len(y) + 1)
    for i, (values, color) in enumerate(zip(weights_by_round, [TEAL, RUST, "#9f906a"])):
        history.bar(rows + (i - 1) * 0.23, values, width=0.22, color=color, label=f"Start of round {i+1}")
    history.set(title="A missed row carries more weight into the next round",
                ylabel="Share of training weight", xlabel="Toy predictor x and observed class",
                xticks=rows, xticklabels=[f"{n} ({target:+d})" for n, target in zip(rows, y)])
    history.legend(frameon=False, ncols=3, loc="upper center", bbox_to_anchor=(0.5, 1))
    history.set_ylim(0, max(map(max, weights_by_round)) * 1.32)
    trace.axis("off")
    table = trace.table(cellText=rules, rowLabels=["1", "2", "3"],
                        colLabels=["Stump split", "Left / right class", "Missed x", "Error", "Vote α"],
                        cellLoc="center", bbox=[0.04, 0.46, 0.92, 0.52])
    for (row, _), cell in table.get_celld().items():
        cell.set_edgecolor("#bbae90")
        cell.set_facecolor(SAND if row == 0 else "white")
    trace.text(0.5, 0.29, "Binary SAMME at learning rate 1:  α = ln[(1 − error) / error]",
               ha="center", va="center", transform=trace.transAxes)
    votes = np.array([est.predict(x[[1]])[0] for est in model.estimators_])
    positive = model.estimator_weights_[votes == 1].sum()
    negative = model.estimator_weights_[votes == -1].sum()
    trace.text(0.5, 0.11, f"For x = 2, class +1 gets {positive:.2f} votes and class −1 gets "
               f"{negative:.2f}. Predict +1.", ha="center", va="center", transform=trace.transAxes)
    figure(fig, bundle, "adaboost-stumps")
