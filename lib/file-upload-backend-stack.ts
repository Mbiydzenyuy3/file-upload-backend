import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda-nodejs';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import * as integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';

export class FileUploadBackendStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // S3 Bucket (where files are stored)
    const uploadBucket = new s3.Bucket(this, 'FileUploadBucket', {
      publicReadAccess: false, // Make sure it's private
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      // Allow browser (client) to make PUT requests directly to the bucket
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT],
          allowedOrigins: ['*'], // In production, lock this to your domain!
          allowedHeaders: ['*'],
        },
      ],
      // Automatically delete objects when the stack is destroyed (good for development)
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    //DynamoDB Table (where metadata is stored)
    const fileMetaTable = new dynamodb.Table(this, 'FileMetaTable', {
      partitionKey: { name: 'fileId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY, // Good for dev
    });

    // Main Lambda Function (the "backend" logic)
    const apiLambda = new lambda.NodejsFunction(this, 'ApiHandler', {
      runtime: Runtime.NODEJS_18_X,
      entry: 'lambda/api.ts', // We will create this file next
      handler: 'handler',
      bundling: {
        minify: true,
        sourceMap: true,
      },
      environment: {
        UPLOAD_BUCKET_NAME: uploadBucket.bucketName,
        FILE_TABLE_NAME: fileMetaTable.tableName,
      },
    });

    // Grant the Lambda permissions
    // To write metadata to DynamoDB
    fileMetaTable.grantReadWriteData(apiLambda);
    // To generate presigned URLs for S3
    uploadBucket.grantPut(apiLambda); // For presigned PUT
    uploadBucket.grantRead(apiLambda); // For presigned GET
    uploadBucket.grantDelete(apiLambda); // For delete

    // API Gateway (the "front door")
    const httpApi = new apigw.HttpApi(this, 'FileUploadApi', {
      corsPreflight: {
        allowHeaders: ['*'],
        allowMethods: [
          apigw.CorsHttpMethod.POST,
          apigw.CorsHttpMethod.GET,
          apigw.CorsHttpMethod.DELETE,
          apigw.CorsHttpMethod.PATCH,
        ],
        allowOrigins: ['*'], // In production, lock this down!
      },
    });

    // Create the Lambda integration
    const lambdaIntegration = new integrations.HttpLambdaIntegration(
      'LambdaIntegration',
      apiLambda
    );

    // Define routes
    // POST /generate-upload-url
    httpApi.addRoutes({
      path: '/generate-upload-url',
      methods: [HttpMethod.POST],
      integration: lambdaIntegration,
    });

    // GET /files
    httpApi.addRoutes({
      path: '/files',
      methods: [HttpMethod.GET],
      integration: lambdaIntegration,
    });

    // GET /files/{fileId}
    httpApi.addRoutes({
      path: '/files/{fileId}',
      methods: [HttpMethod.GET],
      integration: lambdaIntegration,
    });

    // DELETE /files/{fileId}
    httpApi.addRoutes({
      path: '/files/{fileId}',
      methods: [HttpMethod.DELETE],
      integration: lambdaIntegration,
    });

    // PATCH /files/{fileId}
    httpApi.addRoutes({
      path: '/files/{fileId}',
      methods: [HttpMethod.PATCH],
      integration: lambdaIntegration,
    });

    // Output the API endpoint URL
    new cdk.CfnOutput(this, 'ApiEndpoint', {
      value: httpApi.url!,
    });
  }
}
