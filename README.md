# Toronto Data Platform — Part 2 Pipeline

A minimal AWS data pipeline for the TDP take-home. Pulls a CSV from Toronto Open Data once a day, lands it in S3, converts it to Parquet, and exposes it for query in Athena.

## Stacks

The CDK app deploys four stacks:

### TdpStorageStack
- S3 data-lake bucket with three prefixes (`raw/`, `curated/`, `athena-results/`) and lifecycle rules
- SSM parameter with the bucket name

### TdpCatalogStack
- Glue Data Catalog database (`tdp_curated`)
- SSM parameter with the database name

### TdpAthenaStack
- Athena workgroup (`tdp_workgroup`) that writes results to `s3://<bucket>/athena-results/`
- SSM parameter with the workgroup name

### TdpPipelineStack
- Ingest Lambda (Python 3.13) — pulls the CSV from Toronto Open Data
- Transform Lambda (Python 3.13 + AWSSDKPandas layer) — converts CSV to Parquet and registers the Glue table
- S3 event notification on the bucket — fires the transform Lambda when an object lands under `raw/`
- EventBridge Scheduler — invokes the ingest Lambda once a day (06:00 UTC)
- IAM roles for both Lambdas
- SSM parameters with the ingest/transform function names and the Glue table name

## Deploy

### Prerequisites
- AWS credentials configured (`AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` exported, or via `aws configure`)
- Node.js 20+ and npm
- The infrastructure is defined with **AWS CDK** in **TypeScript**. The CDK CLI and TypeScript are installed locally by `npm install` (run by `deploy.sh`), so no global install is required.

### Run
```bash
cd scripts
./deploy.sh
```

The script installs the CDK dependencies, bootstraps CDK in the configured account, and deploys all four stacks.

## Application flow

1. **EventBridge Scheduler** invokes the ingest Lambda once a day.
2. The **ingest Lambda** calls the Toronto Open Data CKAN API, picks the most recent CSV resource for the configured dataset, downloads it, and writes it to S3 at `raw/<dataset>/ingest_date=YYYY-MM-DD/data.csv`.
3. The S3 object-created event triggers the **transform Lambda**.
4. The **transform Lambda** reads the CSV, normalizes column names, optionally hashes PII columns, writes Parquet to `curated/<dataset>/ingest_date=…/`, and creates or updates the Glue table.
5. The dataset is now queryable in **Athena** under the `tdp_workgroup` workgroup against the `tdp_curated.<table>` table.
