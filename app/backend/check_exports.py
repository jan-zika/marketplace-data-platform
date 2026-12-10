"""
Check the exported cities.json and routes.json against the base tables of the local SQL Server database.

The reference is built here from the base tables at the grain of one order line (order_items), without vw_geo and
without the queries in main.py, then aggregated in Python the way the app groups cities (normalize_city). For every
city and route it compares order count, order value, average freight and average distance, and it compares the
totals with the value and freight of delivered order lines counted once. Any difference prints the problems and
exits with code 1. City names are grouped with main.py's normalize_city, so the check does not test that function.

Run from the repo root (needs LOCAL_DB_NAME in .env, like main.py):
    python app/backend/check_exports.py
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

from main import get_conn, normalize_city

PUBLIC_DIR = Path(__file__).parent.parent / "frontend" / "public"

# One row per delivered order line whose customer and seller zip codes both have coordinates, the same population
# vw_geo covers. Coordinates are averaged per zip code and the distance uses the same approximation as vw_geo.
LINES_SQL = """
WITH geo AS (
    SELECT geolocation_zip_code_prefix AS zip,
           AVG(geolocation_lat) AS lat,
           AVG(geolocation_lng) AS lng
    FROM geolocation
    GROUP BY geolocation_zip_code_prefix
)
SELECT oi.order_id,
       oi.price,
       oi.freight_value,
       s.seller_city, s.seller_state,
       c.customer_city, c.customer_state,
       SQRT(POWER((gc.lat - gs.lat) * 111.0, 2) + POWER((gc.lng - gs.lng) * 111.0, 2)) AS distance_km
FROM order_items oi
JOIN orders o    ON o.order_id    = oi.order_id
JOIN customers c ON c.customer_id = o.customer_id
JOIN sellers s   ON s.seller_id   = oi.seller_id
JOIN geo gc      ON gc.zip        = c.customer_zip_code_prefix
JOIN geo gs      ON gs.zip        = s.seller_zip_code_prefix
WHERE o.order_status = 'delivered'
"""

MIN_CITY_ORDERS = 5  # main.py drops a raw city name with fewer delivered orders (HAVING ... >= 5)
MONEY_TOL = 0.011    # one cent plus float noise, per record


def city_key(city, state):
    return normalize_city(city) + '|' + (state or '').lower().strip()


def new_acc():
    return {'orders': set(), 'value': 0.0, 'freight': 0.0, 'distance': 0.0, 'lines': 0}


def add(acc, line):
    acc['orders'].add(line['order_id'])
    acc['value'] += line['price'] + line['freight']
    acc['freight'] += line['freight']
    acc['distance'] += line['distance']
    acc['lines'] += 1


def summary(acc):
    n = acc['lines']
    return {
        'order_count': len(acc['orders']),
        'value': round(acc['value'], 2),
        'avg_freight': round(acc['freight'] / n, 2) if n else 0,
        'avg_distance': round(acc['distance'] / n, 2) if n else 0,
    }


def load_lines():
    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(LINES_SQL)
        rows = cur.fetchall()
    lines = [{
        'order_id': r.order_id,
        'price': float(r.price),
        'freight': float(r.freight_value),
        'seller': (r.seller_city, r.seller_state),
        'customer': (r.customer_city, r.customer_state),
        'distance': float(r.distance_km),
    } for r in rows]
    assert lines, "the reference query returned no order lines"
    return lines


def reference_cities(lines, side):
    """Per normalized city key, from raw city names with at least MIN_CITY_ORDERS orders, as main.py filters."""
    raw = defaultdict(list)
    for line in lines:
        raw[line[side]].append(line)
    out = defaultdict(new_acc)
    for (city, state), group in raw.items():
        if len({l['order_id'] for l in group}) < MIN_CITY_ORDERS:
            continue
        for line in group:
            add(out[city_key(city, state)], line)
    return {k: summary(v) for k, v in out.items()}


def reference_routes(lines):
    out = defaultdict(new_acc)
    for line in lines:
        add(out[city_key(*line['seller']) + '>' + city_key(*line['customer'])], line)
    return {k: summary(v) for k, v in out.items()}


def compare(name, exported, reference, fields):
    """exported/reference: {key: {field: value}}; fields: [(exported_field, reference_field, tolerance)]."""
    problems = []
    missing = sorted(set(reference) - set(exported))
    extra = sorted(set(exported) - set(reference))
    if missing:
        problems.append(f"{name}: {len(missing)} keys in the reference are not exported, e.g. {missing[:3]}")
    if extra:
        problems.append(f"{name}: {len(extra)} exported keys are not in the reference, e.g. {extra[:3]}")
    for exp_field, ref_field, tol in fields:
        bad = [(k, exported[k][exp_field], reference[k][ref_field])
               for k in sorted(set(exported) & set(reference))
               if abs(exported[k][exp_field] - reference[k][ref_field]) > tol]
        if bad:
            bad.sort(key=lambda b: abs(b[1] - b[2]), reverse=True)
            k, e, r = bad[0]
            problems.append(f"{name}.{exp_field}: {len(bad)} of {len(exported)} differ; largest {k}: "
                            f"exported {e:,.2f}, reference {r:,.2f}")
    return problems


def main(public_dir: Path = PUBLIC_DIR) -> int:
    cities = json.loads((public_dir / "cities.json").read_text(encoding="utf-8"))
    routes = json.loads((public_dir / "routes.json").read_text(encoding="utf-8"))
    lines = load_lines()

    total_value = round(sum(l['price'] + l['freight'] for l in lines), 2)
    total_freight = round(sum(l['freight'] for l in lines), 2)
    total_orders = len({l['order_id'] for l in lines})
    print(f"Base tables: {len(lines):,} delivered order lines in {total_orders:,} orders, "
          f"value R$ {total_value:,.2f}, freight R$ {total_freight:,.2f}")

    ref_seller = reference_cities(lines, 'seller')
    ref_buyer = reference_cities(lines, 'customer')
    ref_routes = reference_routes(lines)

    exp_seller = {c['city_key']: c for c in cities if c['seller_order_count'] > 0}
    exp_buyer = {c['city_key']: c for c in cities if c['buyer_order_count'] > 0}
    exp_routes = {r['seller_key'] + '>' + r['customer_key']: r for r in routes}

    rows = [
        ("routes.json", sum(r['total_revenue'] for r in routes), sum(v['value'] for v in ref_routes.values()),
         sum(r['order_count'] for r in routes), sum(v['order_count'] for v in ref_routes.values())),
        ("cities.json seller side", sum(c['seller_revenue'] for c in cities), sum(v['value'] for v in ref_seller.values()),
         sum(c['seller_order_count'] for c in cities), sum(v['order_count'] for v in ref_seller.values())),
        ("cities.json buyer side", sum(c['buyer_spend'] for c in cities), sum(v['value'] for v in ref_buyer.values()),
         sum(c['buyer_order_count'] for c in cities), sum(v['order_count'] for v in ref_buyer.values())),
    ]
    print(f"{'':26}{'exported value':>18}{'reference value':>18}{'exported orders':>17}{'reference orders':>18}")
    for name, ev, rv, eo, ro in rows:
        print(f"{name:26}{ev:>18,.2f}{rv:>18,.2f}{eo:>17,}{ro:>18,}")
    print("(routes: every line counted once; cities: only raw city names with at least 5 orders, as the app filters;"
          " an order with sellers in two cities counts once per seller city and route)")

    problems = []
    problems += compare("routes", exp_routes, ref_routes, [
        ('order_count', 'order_count', 0), ('total_revenue', 'value', MONEY_TOL),
        ('avg_freight', 'avg_freight', MONEY_TOL), ('avg_distance_km', 'avg_distance', MONEY_TOL)])
    problems += compare("cities seller", exp_seller, ref_seller, [
        ('seller_order_count', 'order_count', 0), ('seller_revenue', 'value', MONEY_TOL),
        ('seller_avg_freight', 'avg_freight', MONEY_TOL), ('seller_avg_distance', 'avg_distance', MONEY_TOL)])
    problems += compare("cities buyer", exp_buyer, ref_buyer, [
        ('buyer_order_count', 'order_count', 0), ('buyer_spend', 'value', MONEY_TOL),
        ('buyer_avg_freight', 'avg_freight', MONEY_TOL), ('buyer_avg_distance', 'avg_distance', MONEY_TOL)])
    route_total = sum(r['total_revenue'] for r in routes)
    if abs(route_total - total_value) > 0.01 * len(routes):
        problems.append(f"routes.json total value R$ {route_total:,.2f} is not the base-table value "
                        f"R$ {total_value:,.2f} counted once")

    if problems:
        print("\nFAILED:")
        for p in problems:
            print("  " + p)
        print(f"{len(problems)} check(s) failed: the exports do not match the base tables")
        return 1
    print("\nOK: every city and route matches the base tables; the route values add up to the value counted once.")
    return 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]) if len(sys.argv) > 1 else PUBLIC_DIR))
