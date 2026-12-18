#!/usr/bin/env python3
"""
prepare_indian_foods.py

Builds a validated JSON catalog of verified Indian foods and cooked recipes from:
  1. ANUVAAD Indian Nutrient Databank (ANUVAAD_INDB_2024.xlsx)
  2. Official @ifct2017/compositions CSV (index.csv) for clean names + regional aliases

Strictly filters to verified Indian datasets (IFCT 2017, IFCT 2004, INDB cooked
recipes: asc_manual, bfp_manual, open_source_recipes) and enforces range + Atwater
energy validation to reject known source errata.

Usage:
  python scripts/prepare_indian_foods.py --indb <ANUVAAD_INDB_2024.xlsx> --ifct-csv <index.csv> --out <indian_foods.json>
"""

import argparse
import csv
import json
import math
import re
from collections import Counter
from pathlib import Path

import openpyxl

ALLOWED_SOURCES = {
    "ifct2017": ("ifct_2017", 0),
    "ifct2004": ("ifct_2004", 1),
    "asc_manual": ("indb_asc", 2),
    "bfp_manual": ("indb_bfp", 3),
    "open_source_recipes": ("indb_osr", 4),
}

LANG_PREFIX_RE = re.compile(
    r"^(?:A|Ass|B|E|G|Guj|H|Kan|Kash|Kh|Kon|M|Mal|Mar|O|P|S|Tam|Tel|U|Common)\.\s*",
    re.IGNORECASE,
)

NON_ALIAS_PAREN_RE = re.compile(
    r"^(?:with|without|plain|salted|unsalted|sweet|sweetened|unsweetened|raw|cooked|boiled|fried|"
    r"fresh|dry|dried|whole|split|medium|small|large|thick|thin|red|green|black|white|brown|"
    r"yellow|indian|sp\.|spp\.|var\.|40%.*|\d+.*)$",
    re.IGNORECASE,
)


def parse_ifct_lang(lang_raw: str, exclude_lower: set[str]) -> list[str]:
    if not lang_raw:
        return []
    cleaned = re.sub(r"\[[^\]]*\]", " ", lang_raw)
    aliases: list[str] = []
    seen = set(exclude_lower)

    for seg in cleaned.split(";"):
        seg = seg.strip().rstrip(".")
        if not seg:
            continue
        seg = LANG_PREFIX_RE.sub("", seg).strip()
        for part in seg.split(","):
            alias = re.sub(r"\s+", " ", part).strip(" .;-")
            key = alias.lower()
            if len(alias) < 2 or len(alias) > 60 or key in seen:
                continue
            seen.add(key)
            aliases.append(alias)
            if len(aliases) >= 16:
                return aliases
    return aliases


def extract_paren_aliases(name: str, exclude_lower: set[str]) -> list[str]:
    aliases: list[str] = []
    seen = set(exclude_lower)
    for match in re.findall(r"\(([^()]{2,60})\)", name):
        inner = re.sub(r"\s+", " ", match).strip()
        if not inner or NON_ALIAS_PAREN_RE.match(inner):
            continue
        for part in re.split(r"[,/]", inner):
            alias = part.strip()
            key = alias.lower()
            if len(alias) < 2 or len(alias) > 60 or key in seen:
                continue
            seen.add(key)
            aliases.append(alias)
    return aliases


def validate_macros(kcal: float, p: float, c: float, f: float, fib: float) -> bool:
    vals = (kcal, p, c, f, fib)
    if any(not math.isfinite(v) or v < 0 for v in vals):
        return False
    if kcal > 920 or (p + c + f + fib) > 105:
        return False
    atw = 4.0 * p + 4.0 * c + 9.0 * f
    if kcal > 25.0 and abs(atw - kcal) / kcal > 0.25:
        return False
    if kcal <= 25.0 and abs(atw - kcal) > 12.0:
        return False
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare validated IFCT + INDB JSON dataset")
    parser.add_argument("--indb", required=True, help="Path to ANUVAAD_INDB_2024.xlsx")
    parser.add_argument("--ifct-csv", required=True, help="Path to @ifct2017/compositions index.csv")
    parser.add_argument("--out", required=True, help="Output JSON path")
    args = parser.parse_args()

    ifct_meta: dict[str, dict[str, str]] = {}
    with open(args.ifct_csv, encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            code = row["Food Code; code"].strip()
            ifct_meta[code] = {
                "name": re.sub(r"\s+", " ", row["Food Name; name"].strip()),
                "scie": re.sub(r"\s+", " ", row["Scientific Name; scie"].strip()),
                "lang": row["Local Name; lang"].strip(),
            }

    common_counts = Counter(v["name"].lower() for v in ifct_meta.values())

    wb = openpyxl.load_workbook(args.indb, read_only=True, data_only=True)
    ws = wb["INDB"]
    rows = list(ws.iter_rows(values_only=True))
    hdr = rows[0]
    idx = {k: i for i, k in enumerate(hdr)}

    rejected = Counter()
    by_norm: dict[str, dict] = {}

    for r in rows[1:]:
        if not any(r):
            continue
        code = str(r[idx["food_code"]] or "").strip()
        raw_name = re.sub(r"\s+", " ", str(r[idx["food_name"]] or "").strip())
        src = str(r[idx["primarysource"]] or "").strip()

        if src not in ALLOWED_SOURCES:
            rejected[f"non_indian_source:{src}"] += 1
            continue

        kcal_v = r[idx["energy_kcal"]]
        p_v = r[idx["protein_g"]]
        c_v = r[idx["carb_g"]]
        f_v = r[idx["fat_g"]]
        fib_v = r[idx["fibre_g"]]
        if not raw_name or any(v is None for v in (kcal_v, p_v, c_v, f_v)):
            rejected["missing_fields"] += 1
            continue

        kcal = float(kcal_v)
        p = float(p_v)
        c = float(c_v)
        f = float(f_v)
        fib = float(fib_v) if fib_v is not None else 0.0

        if not validate_macros(kcal, p, c, f, fib):
            rejected[f"validation_gate:{src}"] += 1
            continue

        serv_unit_raw = str(r[idx["servings_unit"]] or "").strip() if "servings_unit" in idx else ""
        serv_kcal_v = r[idx["unit_serving_energy_kcal"]] if "unit_serving_energy_kcal" in idx else None
        serv_p_v = r[idx["unit_serving_protein_g"]] if "unit_serving_protein_g" in idx else None
        serv_c_v = r[idx["unit_serving_carb_g"]] if "unit_serving_carb_g" in idx else None
        serv_f_v = r[idx["unit_serving_fat_g"]] if "unit_serving_fat_g" in idx else None

        serving_unit = re.sub(r"\s+", " ", serv_unit_raw).strip() if serv_unit_raw else None
        serving_weight_g = None
        if serving_unit:
            derived_w = None
            if serv_kcal_v is not None and kcal > 1.0 and float(serv_kcal_v) > 0:
                derived_w = (float(serv_kcal_v) / kcal) * 100.0
            elif (
                serv_p_v is not None
                and serv_c_v is not None
                and serv_f_v is not None
                and (p + c + f) > 1.0
            ):
                unit_macro_sum = float(serv_p_v) + float(serv_c_v) + float(serv_f_v)
                if unit_macro_sum > 0:
                    derived_w = (unit_macro_sum / (p + c + f)) * 100.0

            if derived_w is not None and math.isfinite(derived_w) and 5.0 <= derived_w <= 750.0:
                serving_weight_g = round(derived_w, 1)
            else:
                serving_unit = None

        source_ref, prio = ALLOWED_SOURCES[src]

        if src == "ifct2017" and code in ifct_meta:
            meta = ifct_meta[code]
            base_name = meta["name"]
            if common_counts[base_name.lower()] > 1 and meta["scie"]:
                display_name = f"{base_name} ({meta['scie']})"
            else:
                display_name = base_name
            exclude = {display_name.lower()}
            if meta["scie"]:
                exclude.add(meta["scie"].lower())
            local_names = parse_ifct_lang(meta["lang"], exclude)
        else:
            display_name = raw_name
            local_names = extract_paren_aliases(display_name, {display_name.lower()})

        entry = {
            "food_code": code,
            "name": display_name,
            "local_names": local_names,
            "calories_per_100g": round(kcal, 1),
            "protein_per_100g": round(p, 1),
            "carbs_per_100g": round(c, 1),
            "fat_per_100g": round(f, 1),
            "fiber_per_100g": round(fib, 1),
            "serving_unit": serving_unit,
            "serving_weight_g": serving_weight_g,
            "source_ref": source_ref,
            "verified": True,
            "_prio": prio,
        }

        norm = display_name.lower()
        existing = by_norm.get(norm)
        if existing is None:
            by_norm[norm] = entry
        else:
            # Keep higher-priority source and merge aliases
            merged_aliases = list(dict.fromkeys(existing["local_names"] + entry["local_names"]))[:16]
            if prio < existing["_prio"]:
                entry["local_names"] = merged_aliases
                by_norm[norm] = entry
            else:
                existing["local_names"] = merged_aliases
            rejected["deduped_internal"] += 1

    output = []
    source_counts = Counter()
    for item in sorted(by_norm.values(), key=lambda x: (x["_prio"], x["name"].lower())):
        source_counts[item["source_ref"]] += 1
        item.pop("_prio", None)
        output.append(item)

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Prepared {len(output)} verified Indian foods -> {out_path}")
    print("By source_ref:", dict(source_counts))
    print("Filtered/skipped:", dict(rejected))


if __name__ == "__main__":
    main()
