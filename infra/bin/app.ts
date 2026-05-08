#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { TdpStorageStack } from "../lib/tdp-storage-stack";
import { TdpCatalogStack } from "../lib/tdp-catalog-stack";
import { TdpAthenaStack } from "../lib/tdp-athena-stack";
import { TdpPipelineStack } from "../lib/tdp-pipeline-stack";

const app = new cdk.App();

const datasetName = app.node.tryGetContext("datasetName") as string;
const ckanBaseUrl = app.node.tryGetContext("ckanBaseUrl") as string;
const wranglerLayerVersion = app.node.tryGetContext(
  "wranglerLayerVersion",
) as string;
const piiColumns = "station";
const glueDatabaseName = "tdp_curated";
const ssmPrefix = "/tdp";

const account = process.env.CDK_DEFAULT_ACCOUNT;
const region = process.env.CDK_DEFAULT_REGION ?? "ca-central-1";

const bucketName = account
  ? `tdp-data-lake-${account}-${region}`
  : "tdp-data-lake-unset";

const env = { account, region };

new TdpStorageStack(app, "TdpStorageStack", {
  bucketName,
  ssmPrefix,
  env,
  description: "Toronto Data Platform – data-lake S3 bucket (storage layer)",
});

new TdpCatalogStack(app, "TdpCatalogStack", {
  databaseName: glueDatabaseName,
  databaseDescription: "TDP curated datasets (Part 2 demo)",
  ssmPrefix,
  env,
  description: "Toronto Data Platform – Glue catalog/database (catalog layer)",
});

new TdpAthenaStack(app, "TdpAthenaStack", {
  resultsBucketName: bucketName,
  ssmPrefix,
  env,
  description: "Toronto Data Platform – Athena workgroup (query layer)",
});

new TdpPipelineStack(app, "TdpPipelineStack", {
  datasetName,
  ckanBaseUrl,
  wranglerLayerVersion,
  piiColumns,
  bucketName,
  glueDatabaseName,
  ssmPrefix,
  env,
  description:
    "Toronto Data Platform – ingest + transform pipeline (compute layer)",
});
