#!/usr/bin/env bash

cd ../infra

echo "==> Installing CDK dependencies"
npm install --silent

echo "==> Bootstrapping CDK (idempotent)"
npx cdk bootstrap

echo "==> Deploying TdpCatalogStack then TdpPipelineStack"
npx cdk deploy --all \
  --require-approval never \
  --outputs-file ../outputs.json

echo "==> Done. Stack outputs:"
cat ../outputs.json
