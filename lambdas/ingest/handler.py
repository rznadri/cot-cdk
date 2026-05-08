import json
import logging
import os
import urllib.parse
import urllib.request
from datetime import datetime, timezone

import boto3

LOG = logging.getLogger()
LOG.setLevel(logging.INFO)

s3 = boto3.client("s3")

CKAN_BASE_URL = os.environ["CKAN_BASE_URL"]
DATASET_NAME = os.environ["DATASET_NAME"]
DATA_BUCKET = os.environ["DATA_BUCKET"]
RAW_PREFIX = os.environ.get("RAW_PREFIX", "raw")
MAX_BYTES = int(os.environ.get("MAX_BYTES", str(9 * 1024 * 1024)))

USER_AGENT = "tdp-ingest/1.0"


def http_get(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if resp.status != 200:
            raise RuntimeError(f"GET {url} returned HTTP {resp.status}")
        body = resp.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise RuntimeError(f"Resource at {url} exceeds size cap of {MAX_BYTES} bytes")
    return body


def pick_csv_resource(package_id: str) -> dict:
    url = f"{CKAN_BASE_URL}/package_show?id={urllib.parse.quote(package_id)}"
    payload = json.loads(http_get(url, timeout=30))
    if not payload.get("success"):
        raise RuntimeError(f"CKAN package_show failed for '{package_id}'")

    resources = payload["result"].get("resources", []) or []
    csvs = [
        r
        for r in resources
        if (r.get("format") or "").strip().lower() == "csv" and r.get("url")
    ]
    if not csvs:
        raise RuntimeError(f"No CSV resource found on dataset '{package_id}'")

    csvs.sort(key=lambda r: r.get("last_modified") or "", reverse=True)
    chosen = csvs[0]
    LOG.info(
        "Selected resource id=%s name=%r last_modified=%s",
        chosen.get("id"),
        chosen.get("name"),
        chosen.get("last_modified"),
    )
    return chosen


def lambda_handler(event, context):
    ingest_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    LOG.info("Ingest start dataset=%s ingest_date=%s", DATASET_NAME, ingest_date)

    resource = pick_csv_resource(DATASET_NAME)
    csv_url = resource["url"]

    body = http_get(csv_url, timeout=120)

    key = f"{RAW_PREFIX}/{DATASET_NAME}/ingest_date={ingest_date}/data.csv"
    s3.put_object(
        Bucket=DATA_BUCKET,
        Key=key,
        Body=body,
        ContentType="text/csv",
        Metadata={
            "source": "toronto-open-data",
            "dataset": DATASET_NAME,
            "resource-id": str(resource.get("id", "")),
            "resource-last-modified": str(resource.get("last_modified", "")),
            "ingest-date": ingest_date,
        },
    )
    LOG.info(
        "Wrote raw object bytes=%d s3://%s/%s",
        len(body),
        DATA_BUCKET,
        key,
    )

    return {
        "bucket": DATA_BUCKET,
        "key": key,
        "bytes": len(body),
        "ingest_date": ingest_date,
        "resource_id": resource.get("id"),
    }
