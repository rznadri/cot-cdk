import {
  Stack,
  StackProps,
  CfnOutput,
  aws_athena as athena,
  aws_ssm as ssm,
} from "aws-cdk-lib";
import { Construct } from "constructs";

export interface TdpAthenaStackProps extends StackProps {
  readonly resultsBucketName: string;
  readonly workgroupName?: string;
  readonly resultsPrefix?: string;
  readonly ssmPrefix: string;
}

export class TdpAthenaStack extends Stack {
  public readonly workgroupName: string;

  constructor(scope: Construct, id: string, props: TdpAthenaStackProps) {
    super(scope, id, props);
    const workgroupName = props.workgroupName ?? "tdp_workgroup";
    const resultsPrefix = props.resultsPrefix ?? "athena-results";
    this.workgroupName = workgroupName;

    const wg = new athena.CfnWorkGroup(this, "AthenaWorkgroup", {
      name: workgroupName,
      recursiveDeleteOption: true,
      workGroupConfiguration: {
        enforceWorkGroupConfiguration: true,
        publishCloudWatchMetricsEnabled: false,
        resultConfiguration: {
          outputLocation: `s3://${props.resultsBucketName}/${resultsPrefix}/`,
          encryptionConfiguration: { encryptionOption: "SSE_S3" },
        },
      },
    });

    new CfnOutput(this, "AthenaWorkgroupOut", { value: wg.name! });

    new ssm.StringParameter(this, "WorkgroupNameParam", {
      parameterName: `${props.ssmPrefix}/athena/workgroup-name`,
      stringValue: workgroupName,
      description: "TDP Athena workgroup name",
      tier: ssm.ParameterTier.STANDARD,
    });
  }
}
