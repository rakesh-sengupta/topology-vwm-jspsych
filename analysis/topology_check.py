#!/usr/bin/env python3
"""Topology check for the pilot's display classes (item-level constraint rules; standard library only).

Builds the constraint graph of a four-item display under a stated edge rule, forms its clique (flag)
complex, and computes the Betti numbers beta0 and beta1 over GF(2).

Positions 0..3 are the corners of a square in order around it (i and i+1 adjacent, i and i+2 diagonal).
A display is given by the family label at each position, e.g. "AABB" (segregated) or "ABAB" (interleaved).

Rules (pre-register one before building the stimulus set):
  adjacent_or_same_family : edge if spatially adjacent OR same colour family
  all_in_window           : edge between every pair (receptive-field window covers the diagonal)
  adjacent_diff_family    : edge if spatially adjacent AND different family (a heterogeneous boundary)

The NSPFB rule works on feature tokens, not items, and may differ; replace edges() with it when it is fixed.

usage: python3 analysis/topology_check.py            # runs the unit tests and prints the table
"""
from itertools import combinations


def edges(labels, rule):
    n = len(labels)
    out = set()
    for i, j in combinations(range(n), 2):
        adjacent = (j - i) % n in (1, n - 1)
        same = labels[i] == labels[j]
        if rule == "adjacent_or_same_family":
            ok = adjacent or same
        elif rule == "all_in_window":
            ok = True
        elif rule == "adjacent_diff_family":
            ok = adjacent and not same
        else:
            raise ValueError(rule)
        if ok:
            out.add((i, j))
    return out


def clique_complex(n, E):
    simplices = {0: [(v,) for v in range(n)], 1: sorted(E)}
    k = 2
    while True:
        nxt = [c for c in combinations(range(n), k + 1) if all(tuple(sorted(e)) in E for e in combinations(c, 2))]
        if not nxt:
            break
        simplices[k] = nxt
        k += 1
    return simplices


def rank_gf2(rows):
    rows = [r for r in rows if r]
    rank = 0
    while rows:
        pivot = rows.pop()
        if not pivot:
            continue
        rank += 1
        low = pivot & -pivot
        rows = [r ^ pivot if r & low else r for r in rows]
        rows = [r for r in rows if r]
    return rank


def boundary_rank(simplices, k):
    """Rank of the boundary map from k-simplices to (k-1)-simplices over GF(2)."""
    if k not in simplices or k - 1 not in simplices:
        return 0
    index = {s: i for i, s in enumerate(simplices[k - 1])}
    rows = []
    for s in simplices[k]:
        r = 0
        for face in combinations(s, k):
            r |= 1 << index[face]
        rows.append(r)
    return rank_gf2(rows)


def betti(n, E):
    S = clique_complex(n, E)
    b0 = len(S[0]) - boundary_rank(S, 1)
    b1 = len(S.get(1, [])) - boundary_rank(S, 1) - boundary_rank(S, 2)
    return b0, b1


def _tests():
    assert betti(4, {(0, 1), (1, 2), (2, 3), (0, 3)}) == (1, 1), "4-cycle"
    assert betti(4, set(combinations(range(4), 2))) == (1, 0), "K4"
    assert betti(3, {(0, 1), (1, 2), (0, 2)}) == (1, 0), "filled triangle"
    assert betti(4, {(0, 1), (2, 3)}) == (2, 0), "two disjoint edges"
    assert betti(5, {(0, 1), (1, 2), (2, 3), (3, 4), (0, 4)}) == (1, 1), "5-cycle"
    # two triangles sharing an edge plus a pendant 4-cycle
    assert betti(6, {(0, 1), (1, 2), (0, 2), (2, 3), (3, 4), (4, 5), (2, 5)}) == (1, 1)


if __name__ == "__main__":
    _tests()
    print("unit tests passed\n")
    displays = {"segregated (AABB)": "AABB", "interleaved (ABAB)": "ABAB"}
    print(f"{'rule':26s} {'display':20s} beta0 beta1")
    for rule in ("adjacent_or_same_family", "all_in_window", "adjacent_diff_family"):
        for name, lab in displays.items():
            b0, b1 = betti(4, edges(lab, rule))
            print(f"{rule:26s} {name:20s} {b0:5d} {b1:5d}")
    print("\nOnly adjacent_diff_family gives the intended labels (segregated beta1 = 0, interleaved beta1 = 1).")
