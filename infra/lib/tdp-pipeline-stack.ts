import * as path from "path";
import {
  Stack,
  StackProps,
  Duration,
  CfnOutput,
  Size,
  aws_s3 as s3,
  aws_s3_notifications as s3n,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_logs as logs,
  aws_events as events,
  aws_scheduler as scheduler,
  aws_scheduler_targets as scheduler_targets,
  aws_ssm as ssm,
} from "aws-cdk-lib";
import { Construct } from "constructs";

export interface TdpPipelineStackProps extends StackProps {
  readonly datasetName: string;
  readonly ckanBaseUrl: string;
  readonly wranglerLayerVersion: string;
  readonly piiColumns: string;
  readonly bucketName: string;
  readonly glueDatabaseName: string;
  readonly ssmPrefix: string;
}

export class TdpPipelineStack extends Stack {
  constructor(scope: Construct, id: string, props: TdpPipelineStackProps) {
    super(scope, id, props);

    const {
      datasetName,
      ckanBaseUrl,
      wranglerLayerVersion,
      piiColumns,
      bucketName,
      glueDatabaseName,
      ssmPrefix,
    } = props;
    const tableName = datasetName.replace(/-/g, "_");
    const pipelineParamPrefix = `${ssmPrefix}/pipeline/${datasetName}`;

    const dataBucket = s3.Bucket.fromBucketName(
      this,
      "ImportedDataBucket",
      bucketName,
    );

    const ingestFn = new lambda.Function(this, "IngestFunction", {
      runtime: lambda.Runtime.PYTHON_3_13,
      handler: "handler.lambda_handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "..", "..", "lambdas", "ingest"),
      ),
      timeout: Duration.minutes(5),
      memorySize: 512,
      logRetention: logs.RetentionDays.ONE_MONTH,
      environment: {
        DATA_BUCKET: bucketName,
        RAW_PREFIX: "raw",
        DATASET_NAME: datasetName,
        CKAN_BASE_URL: ckanBaseUrl,
        MAX_BYTES: String(9 * 1024 * 1024),
      },
    });
    dataBucket.grantPut(ingestFn, "raw/*");

    const wranglerLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "AWSSDKPandasLayer",
      `arn:aws:lambda:${this.region}:336392948345:layer:AWSSDKPandas-Python313:12`,
    );

    const transformFn = new lambda.Function(this, "TransformFunction", {
      runtime: lambda.Runtime.PYTHON_3_13,
      handler: "handler.lambda_handler",
      code: lambda.Code.fromAsset(
        path.join(__dirname, "..", "..", "lambdas", "transform"),
      ),
      timeout: Duration.minutes(10),
      memorySize: 1024,
      logRetention: logs.RetentionDays.ONE_MONTH,
      layers: [wranglerLayer],
      environment: {
        DATA_BUCKET: bucketName,
        RAW_PREFIX: "raw",
        CURATED_PREFIX: "curated",
        DATASET_NAME: datasetName,
        GLUE_DATABASE: glueDatabaseName,
        GLUE_TABLE: tableName,
        PII_COLUMNS: piiColumns,
      },
    });
    dataBucket.grantRead(transformFn, "raw/*");
    dataBucket.grantReadWrite(transformFn, "curated/*");
    transformFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "glue:GetDatabase",
          "glue:GetTable",
          "glue:CreateTable",
          "glue:UpdateTable",
          "glue:GetPartition",
          "glue:GetPartitions",
          "glue:CreatePartition",
          "glue:UpdatePartition",
          "glue:BatchCreatePartition",
          "glue:DeletePartition",
        ],
        resources: [
          `arn:aws:glue:${this.region}:${this.account}:catalog`,
          `arn:aws:glue:${this.region}:${this.account}:database/${glueDatabaseName}`,
          `arn:aws:glue:${this.region}:${this.account}:table/${glueDatabaseName}/*`,
        ],
      }),
    );

    dataBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.LambdaDestination(transformFn),
      { prefix: "raw/" },
    );

    new scheduler.Schedule(this, "DailyIngestRule", {
      schedule: events.Schedule.cron({ minute: "0", hour: "6" }),
      target: new scheduler_targets.LambdaInvoke(ingestFn, {
        input: scheduler.ScheduleTargetInput.fromObject({
          payload: "useful",
        }),
      }),
    });

    new CfnOutput(this, "GlueDatabaseOut", { value: glueDatabaseName });
    new CfnOutput(this, "GlueTableOut", { value: tableName });
    new CfnOutput(this, "IngestFunctionNameOut", {
      value: ingestFn.functionName,
    });
    new CfnOutput(this, "TransformFunctionNameOut", {
      value: transformFn.functionName,
    });

    new ssm.StringParameter(this, "IngestFunctionNameParam", {
      parameterName: `${pipelineParamPrefix}/ingest-function-name`,
      stringValue: ingestFn.functionName,
      description: `Ingest Lambda function name for dataset ${datasetName}`,
      tier: ssm.ParameterTier.STANDARD,
    });
    new ssm.StringParameter(this, "TransformFunctionNameParam", {
      parameterName: `${pipelineParamPrefix}/transform-function-name`,
      stringValue: transformFn.functionName,
      description: `Transform Lambda function name for dataset ${datasetName}`,
      tier: ssm.ParameterTier.STANDARD,
    });
    new ssm.StringParameter(this, "GlueTableNameParam", {
      parameterName: `${pipelineParamPrefix}/glue-table-name`,
      stringValue: tableName,
      description: `Glue table name for dataset ${datasetName}`,
      tier: ssm.ParameterTier.STANDARD,
    });
  }
}
