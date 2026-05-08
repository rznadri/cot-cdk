import hashlib
import logging
import os
import urllib.parse
from datetime import datetime, timezone
from io import BytesIO

import awswrangler as wr
import boto3
import pandas as pd

LOG = logging.getLogger()
LOG.setLevel(logging.INFO)

s3 = boto3.client("s3")

DATA_BUCKET = os.environ["DATA_BUCKET"]
RAW_PREFIX = os.environ.get("RAW_PREFIX", "raw")
CURATED_PREFIX = os.environ.get("CURATED_PREFIX", "curated")
DATASET_NAME = os.environ["DATASET_NAME"]
GLUE_DATABASE = os.environ["GLUE_DATABASE"]
GLUE_TABLE = os.environ["GLUE_TABLE"]
PII_COLUMNS = [
    c.strip() for c in os.environ.get("PII_COLUMNS", "").split(",") if c.strip()
]


def hash_value(v):
    if pd.isna(v):
        return v
    return hashlib.sha256(str(v).encode("utf-8")).hexdigest()[:16]


def normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    new_cols = []
    for c in df.columns:
        normalized = "".join(ch.lower() if ch.isalnum() else "_" for ch in str(c))
        while "__" in normalized:
            normalized = normalized.replace("__", "_")
        new_cols.append(normalized.strip("_") or "col")
    df.columns = new_cols
    return df


def extract_partition(key: str) -> str:
    for part in key.split("/"):
        if part.startswith("ingest_date="):
            return part.split("=", 1)[1]
    LOG.warning("No ingest_date= partition in key %s; using today (UTC)", key)
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def process_object(bucket: str, key: str) -> dict:
    LOG.info("Processing s3://%s/%s", bucket, key)
    obj = s3.get_object(Bucket=bucket, Key=key)
    df = pd.read_csv(BytesIO(obj["Body"].read()), low_memory=False)
    LOG.info("Read CSV rows=%d cols=%d", len(df), len(df.columns))

    df = normalize_columns(df)

    for col in PII_COLUMNS:
        if col in df.columns:
            df[col] = df[col].map(hash_value)
            LOG.info("Masked PII column '%s'", col)
        else:
            LOG.info("PII column '%s' not present in this dataset; skipping", col)

    ingest_date = extract_partition(key)
    df["ingest_date"] = ingest_date

    out_path = f"s3://{DATA_BUCKET}/{CURATED_PREFIX}/{DATASET_NAME}/"
    LOG.info(
        "Writing parquet path=%s partition=ingest_date=%s table=%s.%s",
        out_path,
        ingest_date,
        GLUE_DATABASE,
        GLUE_TABLE,
    )

    result = wr.s3.to_parquet(
        df=df,
        path=out_path,
        dataset=True,
        database=GLUE_DATABASE,
        table=GLUE_TABLE,
        partition_cols=["ingest_date"],
        mode="overwrite_partitions",
        compression="snappy",
        schema_evolution=True,
    )
    paths = result.get("paths", [])
    LOG.info("Wrote %d parquet file(s)", len(paths))

    return {
        "source_key": key,
        "rows": int(len(df)),
        "ingest_date": ingest_date,
        "parquet_paths": paths,
    }


def lambda_handler(event, context):
    results = []

    if "Records" in event:
        for rec in event["Records"]:
            if rec.get("eventSource") != "aws:s3":
                continue
            bucket = rec["s3"]["bucket"]["name"]
            key = urllib.parse.unquote_plus(rec["s3"]["object"]["key"])
            results.append(process_object(bucket, key))
    elif "bucket" in event and "key" in event:
        results.append(process_object(event["bucket"], event["key"]))
    else:
        raise ValueError(
            f"Unsupported event shape; expected S3 Records or bucket/key, got: "
            f"{sorted(event.keys())}"
        )

    return {"processed": results}
