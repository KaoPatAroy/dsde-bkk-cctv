"""RQ2 street typology: cluster the 100 cameras on their visible-vehicle composition.

Features: per-camera shares of car / motorcycle / bus / truck as ratio of sums over ok DAYTIME frames
(07-17h) -> CLR (pseudocount in share space) -> standardized. k-means (k=2..6) with Ward hierarchical
clustering as a robustness check. k is chosen among 3..5 by silhouette subject to stability
(adjusted Rand index under camera subsampling) and a minimum cluster size; the full table is reported.
Person per frame is NOT a clustering input (optional variant only); it is shown per cluster.

Sensitivity: uniform motorcycle scale-up (x1.5, x2), a camera-varying under-detection (x2 for the
third of cameras with the smallest median vehicle box = far views), and random log-normal
per-camera factors. Because standardized CLR is invariant to a *constant* multiplicative change of one
part, uniform scaling should barely change the clusters; camera-varying under-detection can.

Usage: python -m analysis.typology [--data-root DIR] [--out DIR]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import polars as pl
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.optimize import linear_sum_assignment
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, silhouette_samples, silhouette_score

from analysis import common as C
from pipeline.detector import active_paths

K_RANGE = range(2, 7)
K_ELIGIBLE = range(3, 6)  # PROPOSAL A10.2: "3-5 street types"
MIN_CLUSTER = 5
MIN_STABILITY = 0.6
N_REPS = 200
SIL_TOL = 0.02

CLASS_NAME = {
    "motorcycle": "motorcycle-heavy",
    "bus": "bus corridor",
    "truck": "truck/van-heavy",
    "car": "car-dominant arterial",
}
CLASS_PLAIN = {"car": "cars", "motorcycle": "motorcycles", "bus": "buses", "truck": "trucks/vans"}


def features(vehicle_counts: np.ndarray) -> np.ndarray:
    """Standardized CLR features from (n, 4) vehicle counts."""
    return C.standardize(C.clr(C.counts_to_shares(vehicle_counts)))


def kmeans_labels(x: np.ndarray, k: int, seed: int = C.SEED) -> np.ndarray:
    return KMeans(n_clusters=k, n_init=20, random_state=seed).fit_predict(x)


def ward_labels(x: np.ndarray, k: int) -> np.ndarray:
    return fcluster(linkage(x, method="ward"), t=k, criterion="maxclust") - 1


def match_labels(ref: np.ndarray, other: np.ndarray) -> np.ndarray:
    """Relabel ``other`` so cluster ids line up with ``ref`` (Hungarian on the contingency table)."""
    kr, ko = ref.max() + 1, other.max() + 1
    cont = np.zeros((kr, ko))
    for a, b in zip(ref, other):
        cont[a, b] += 1
    rows, cols = linear_sum_assignment(-cont)
    mapping = {int(c): int(rw) for rw, c in zip(rows, cols)}
    nxt = kr
    out = np.empty_like(other)
    for i, b in enumerate(other):
        if int(b) not in mapping:
            mapping[int(b)] = nxt
            nxt += 1
        out[i] = mapping[int(b)]
    return out


def k_table(x: np.ndarray, hourly_by_date: dict | None, cams: list[str], n_reps: int = N_REPS,
            seed: int = C.SEED) -> list[dict]:
    """Silhouette, cluster sizes, k-means vs Ward agreement and two stability measures per k."""
    rng = np.random.default_rng(seed)
    n = len(x)
    rows = []
    for k in K_RANGE:
        ref = kmeans_labels(x, k)
        ward = ward_labels(x, k)
        sizes = sorted(np.bincount(ref, minlength=k).tolist(), reverse=True)
        sub_ari = []
        for _ in range(n_reps):
            idx = np.sort(rng.choice(n, size=int(0.8 * n), replace=False))
            lab = KMeans(n_clusters=k, n_init=5, random_state=int(rng.integers(1 << 30))).fit_predict(x[idx])
            sub_ari.append(adjusted_rand_score(ref[idx], lab))
        date_ari = []
        if hourly_by_date:
            dates = sorted(hourly_by_date)
            for _ in range(n_reps):
                pick = rng.choice(len(dates), size=len(dates), replace=True)
                cnt = sum(hourly_by_date[dates[i]] for i in pick)
                xb = features(cnt)
                lab = KMeans(n_clusters=k, n_init=5, random_state=int(rng.integers(1 << 30))).fit_predict(xb)
                date_ari.append(adjusted_rand_score(ref, lab))
        rows.append({
            "k": k,
            "silhouette_kmeans": C.r(silhouette_score(x, ref)),
            "silhouette_ward": C.r(silhouette_score(x, ward)),
            "sizes": sizes,
            "min_size": min(sizes),
            "ari_kmeans_vs_ward": C.r(adjusted_rand_score(ref, ward)),
            "stability_ari_camera_subsample_median": C.r(np.median(sub_ari)),
            "stability_ari_camera_subsample_p10": C.r(np.percentile(sub_ari, 10)),
            "stability_ari_date_bootstrap_median": C.r(np.median(date_ari)) if date_ari else None,
            "stability_ari_date_bootstrap_p10": C.r(np.percentile(date_ari, 10)) if date_ari else None,
        })
    return rows


def select_k(table: list[dict]) -> tuple[int, str]:
    """Among k in 3..5 with min cluster size >= 5 and median subsample ARI >= 0.6, take the k-means
    silhouettes within SIL_TOL of the best and pick the most stable one (ties on silhouette are common
    here: the mix is closer to a continuum than to separated groups)."""
    ok = [t for t in table if t["k"] in K_ELIGIBLE and t["min_size"] >= MIN_CLUSTER
          and (t["stability_ari_camera_subsample_median"] or 0) >= MIN_STABILITY]
    rule = (f"k in 3..5 with min size >= {MIN_CLUSTER} and median subsample ARI >= {MIN_STABILITY}; among "
            f"those within {SIL_TOL} silhouette of the best, the highest subsample stability")
    pool = ok
    if not ok:
        pool = [t for t in table if t["k"] in K_ELIGIBLE]
        rule = "no k=3..5 met the stability/size rule; best silhouette among k=3..5 (weak structure)"
    top = max(t["silhouette_kmeans"] for t in pool)
    near = [t for t in pool if t["silhouette_kmeans"] >= top - SIL_TOL]
    best = max(near, key=lambda t: t["stability_ari_camera_subsample_median"] or 0)
    return best["k"], rule


def relabel_by_size(labels: np.ndarray) -> np.ndarray:
    order = np.argsort(-np.bincount(labels), kind="stable")
    remap = {int(old): new for new, old in enumerate(order)}
    return np.array([remap[int(v)] for v in labels])


def name_clusters(x: np.ndarray, labels: np.ndarray, shares: np.ndarray) -> dict[int, str]:
    """Plain-word names from standardized-CLR centroid z-scores (greedy, each class used once).
    A cluster whose best z is < 0.3 is called "mixed traffic"."""
    k = labels.max() + 1
    z = np.array([x[labels == c].mean(axis=0) for c in range(k)])  # (k, 4) in VEHICLES order
    cand = sorted(((z[c, j], c, C.VEHICLES[j]) for c in range(k) for j in range(4)), reverse=True)
    names: dict[int, str] = {}
    used: set[str] = set()
    for zz, c, cls in cand:
        if c in names or cls in used or zz < 0.3:
            continue
        names[c] = CLASS_NAME[cls]
        used.add(cls)
    for c in range(k):
        names.setdefault(c, "mixed traffic")
    seen: dict[str, int] = {}
    for c in range(k):  # disambiguate duplicates
        seen[names[c]] = seen.get(names[c], 0) + 1
        if names[c] == "mixed traffic" and seen[names[c]] > 1:
            names[c] = f"mixed traffic ({seen[names[c]]})"
    return names


def sensitivity(cc: pl.DataFrame, base_labels: np.ndarray, k: int, names: dict[int, str],
                box_area: np.ndarray | None, cams: list[str], n_random: int = 200) -> dict:
    rng = np.random.default_rng(C.SEED + 1)
    scenarios: dict[str, np.ndarray] = {
        "moto x1.5 (uniform)": np.full(len(cams), 1.5),
        "moto x2 (uniform)": np.full(len(cams), 2.0),
    }
    if box_area is not None:
        far = box_area <= np.nanpercentile(box_area, 100 / 3)
        scenarios["moto x2 on far-view third only (small boxes)"] = np.where(far, 2.0, 1.0)
        scenarios["moto x2 on far-view third, x1.5 on middle third"] = np.where(
            far, 2.0, np.where(box_area <= np.nanpercentile(box_area, 200 / 3), 1.5, 1.0))
    out = {}
    for name, f in scenarios.items():
        x = features(C.vehicle_matrix(cc, f))
        lab = match_labels(base_labels, kmeans_labels(x, k))
        sw = np.where(lab != base_labels)[0]
        out[name] = {
            "ari_vs_baseline": C.r(adjusted_rand_score(base_labels, lab)),
            "n_switched": len(sw),
            "switched": [{"camera_id": cams[i], "from": names[int(base_labels[i])],
                          "to": names.get(int(lab[i]), f"cluster {int(lab[i])}")} for i in sw],
        }
    aris, sw_count = [], np.zeros(len(cams))
    for _ in range(n_random):
        f = np.exp(rng.normal(0.0, 0.4, len(cams))) * 1.5
        lab = match_labels(base_labels, kmeans_labels(features(C.vehicle_matrix(cc, f)), k))
        aris.append(adjusted_rand_score(base_labels, lab))
        sw_count += lab != base_labels
    freq = sw_count / n_random
    out["random per-camera factor (x1.5 * lognormal sd 0.4), 200 draws"] = {
        "ari_median": C.r(np.median(aris)), "ari_p10": C.r(np.percentile(aris, 10)),
        "cameras_switching_in_over_half_of_draws": [
            {"camera_id": cams[i], "from": names[int(base_labels[i])], "switch_freq": C.r(freq[i], 2)}
            for i in np.argsort(-freq) if freq[i] > 0.5],
        "n_cameras_ever_switching_over_20pct": int((freq > 0.2).sum()),
    }
    return out


def run(data_root, out) -> dict:
    hourly = C.read_gold(data_root, "camera_hourly_mix")
    cc = C.camera_counts(hourly)
    cams = cc["camera_id"].to_list()
    veh = C.vehicle_matrix(cc)
    x = features(veh)
    shares = C.counts_to_shares(veh)
    box = C.camera_box_area(data_root, cams, active_paths(Path(data_root))[2])

    by_date = {}
    for d in sorted(hourly["date"].unique().to_list()):
        by_date[d] = C.vehicle_matrix(C.camera_counts(hourly, [d]).join(
            pl.DataFrame({"camera_id": cams}), on="camera_id", how="right").fill_null(0))
    table = k_table(x, by_date, cams)
    k, rule = select_k(table)
    lab = relabel_by_size(kmeans_labels(x, k))
    ward = match_labels(lab, ward_labels(x, k))
    names = name_clusters(x, lab, shares)
    sil = silhouette_samples(x, lab)

    person_pf = (cc["person"] / cc["n_ok"]).to_numpy()
    vehicles_pf = (cc.select(pl.sum_horizontal(C.VEHICLES)).to_series() / cc["n_ok"]).to_numpy()
    cam_df = pl.DataFrame({
        "camera_id": cams, "cluster_id": lab.astype(int), "street_type": [names[int(c)] for c in lab],
        "ward_cluster_id": ward.astype(int), "silhouette": sil,
        **{f"share_{c}_day": shares[:, i] for i, c in enumerate(C.VEHICLES)},
        "person_per_frame_day": person_pf, "vehicles_per_frame_day": vehicles_pf,
        "median_box_area_px2": box,
    })
    clusters = []
    for c in range(k):
        m = lab == c
        cent = veh[m].sum(axis=0) / veh[m].sum()  # pooled (ratio of sums) over the type's cameras
        nm = names[c]
        desc = (f"{nm}: pooled {cent[1]:.0%} motorcycles, {cent[0]:.0%} cars, {cent[2]:.0%} buses, "
                f"{cent[3]:.0%} trucks/vans of visible vehicles (daytime). Exploratory group on a continuum "
                f"(silhouette ~0.3), name is relative to the other cameras; provisional detector")
        clusters.append({
            "street_type": nm, "n_cameras": int(m.sum()), "description": desc,
            **{f"share_{cl}": float(cent[i]) for i, cl in enumerate(C.VEHICLES)},
        })
    st = pl.DataFrame(clusters)
    detail_clusters = []
    for c in range(k):
        m = lab == c
        detail_clusters.append({
            "cluster_id": c, "street_type": names[c], "n_cameras": int(m.sum()),
            "median_share": {cl: C.r(np.median(shares[m, i])) for i, cl in enumerate(C.VEHICLES)},
            "pooled_share": {cl: C.r(veh[m, i].sum() / veh[m].sum()) for i, cl in enumerate(C.VEHICLES)},
            "person_per_frame_median": C.r(np.median(person_pf[m])),
            "vehicles_per_frame_median": C.r(np.median(vehicles_pf[m])),
            "median_box_area_px2": C.r(np.nanmedian(box[m]), 0),
            "mean_silhouette": C.r(sil[m].mean()),
            "camera_ids": [cams[i] for i in np.where(m)[0]],
        })
    sens = sensitivity(cc, lab, k, names, box, cams)
    profiles = {}
    for kk in K_ELIGIBLE:
        lk = relabel_by_size(kmeans_labels(x, kk))
        nk = name_clusters(x, lk, shares)
        profiles[str(kk)] = [
            {"street_type": nk[c], "n_cameras": int((lk == c).sum()),
             "pooled_share": {cl: C.r(veh[lk == c, i].sum() / veh[lk == c].sum())
                              for i, cl in enumerate(C.VEHICLES)}}
            for c in range(kk)]
    detail = {
        "provisional": C.PROVISIONAL, "note": C.PROVISIONAL_NOTE,
        "features": "CLR of day (07-17h) car/motorcycle/bus/truck shares (ratio of sums over ok frames), "
                    f"pseudocount {C.PSEUDO_SHARE} in share space, standardized",
        "n_cameras": len(cams), "k_table": table, "chosen_k": k, "selection_rule": rule,
        "kmeans_vs_ward_ari_at_chosen_k": C.r(adjusted_rand_score(lab, ward)),
        "silhouette_chosen": C.r(silhouette_score(x, lab)), "clusters": detail_clusters,
        "profiles_by_k": profiles, "sensitivity_moto_underdetection": sens,
        "sensitivity_note": (
            "Standardized CLR is invariant to a constant multiplicative change of one part, so uniform "
            "motorcycle scaling mostly leaves cluster membership unchanged; what can change it is "
            "under-detection that differs between cameras (far views lose more small objects)."),
    }
    out.mkdir(parents=True, exist_ok=True)
    cam_df.write_parquet(out / "camera_street_type.parquet", compression="zstd")
    st.write_parquet(out / "street_types.parquet", compression="zstd")
    C.write_json(out / "street_types.json", clusters)
    C.write_json(out / "street_types_detail.json", detail)
    return {"detail": detail, "cameras": cam_df, "types": st}


def main() -> None:
    ap = argparse.ArgumentParser()
    C.add_common_args(ap)
    a = ap.parse_args()
    res = run(a.data_root, a.out)
    d = res["detail"]
    print(f"chosen k={d['chosen_k']} ({d['selection_rule']}); silhouette={d['silhouette_chosen']}")
    for t in d["k_table"]:
        print(t)
    for c in d["clusters"]:
        print(c["cluster_id"], c["street_type"], c["n_cameras"], c["pooled_share"])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
