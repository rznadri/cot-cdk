import {
  Stack,
  StackProps,
  Duration,
  RemovalPolicy,
  CfnOutput,
  aws_s3 as s3,
  aws_ssm as ssm,
} from "aws-cdk-lib";
import { Construct } from "constructs";

export interface TdpStorageStackProps extends StackProps {
  readonly bucketName: string;
  readonly ssmPrefix: string;
}

export class TdpStorageStack extends Stack {
  public readonly bucketName: string;

  constructor(scope: Construct, id: string, props: TdpStorageStackProps) {
    super(scope, id, props);
    this.bucketName = props.bucketName;

    new s3.Bucket(this, "DataLakeBucket", {
      bucketName: props.bucketName,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      lifecycleRules: [
        {
          id: "ExpireAthenaResults",
          prefix: "athena-results/",
          expiration: Duration.days(7),
        },
        {
          id: "TransitionRawToIA",
          prefix: "raw/",
          transitions: [
            {
              storageClass: s3.StorageClass.INFREQUENT_ACCESS,
              transitionAfter: Duration.days(30),
            },
          ],
        },
      ],
    });

    new CfnOutput(this, "BucketNameOut", { value: props.bucketName });

    new ssm.StringParameter(this, "BucketNameParam", {
      parameterName: `${props.ssmPrefix}/storage/bucket-name`,
      stringValue: props.bucketName,
      description: "TDP data-lake S3 bucket name",
      tier: ssm.ParameterTier.STANDARD,
    });
  }
}
