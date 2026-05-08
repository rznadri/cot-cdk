import {
  Stack,
  StackProps,
  CfnOutput,
  aws_glue as glue,
  aws_ssm as ssm,
} from "aws-cdk-lib";
import { Construct } from "constructs";

export interface TdpCatalogStackProps extends StackProps {
  readonly databaseName: string;
  readonly databaseDescription?: string;
  readonly ssmPrefix: string;
}

export class TdpCatalogStack extends Stack {
  public readonly databaseName: string;

  constructor(scope: Construct, id: string, props: TdpCatalogStackProps) {
    super(scope, id, props);

    this.databaseName = props.databaseName;

    new glue.CfnDatabase(this, "GlueDatabase", {
      catalogId: this.account,
      databaseInput: {
        name: props.databaseName,
        description: "TDP curated datasets",
      },
    });

    new CfnOutput(this, "GlueDatabaseOut", { value: props.databaseName });

    new ssm.StringParameter(this, "DatabaseNameParam", {
      parameterName: `${props.ssmPrefix}/catalog/database-name`,
      stringValue: props.databaseName,
      description: "TDP Glue Data Catalog database name",
      tier: ssm.ParameterTier.STANDARD,
    });
  }
}
