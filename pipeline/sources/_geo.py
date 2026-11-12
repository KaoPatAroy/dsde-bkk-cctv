"""Shared geo constants: Bangkok bounding box and the metric CRS used for all distances."""

from __future__ import annotations

from pyproj import Transformer

EPSG_METRIC = 32647  # WGS84 / UTM 47N
BBOX_BKK = (13.45, 14.05, 100.30, 101.00)  # lat_min, lat_max, lon_min, lon_max (Bangkok + margin)
to_metric = Transformer.from_crs(4326, EPSG_METRIC, always_xy=True)
