// Booking persistence — one DynamoDB row per Razorpay order.
//
// The row is written at /api/booking/create-order (status=pending) so every
// paid booking has a durable record even if neither the Razorpay webhook nor
// the /book/thanks fallback fires. The reconciler (every 10 minutes) uses the
// status-updatedAt GSI to find pending rows older than 5 minutes and replays
// the confirm-paid send path for any that Razorpay reports as captured.
//
// This is the backbone of the self-healing payment flow. Do not swallow
// errors silently in the create path — a write failure here means the row
// won't exist for the reconciler to catch.

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  awsRegion,
  awsAccessKeyId,
  awsSecretAccessKey,
  bookingsTableName,
} from "./aws-runtime-config";

const client = new DynamoDBClient({
  region: awsRegion,
  ...(awsAccessKeyId
    ? {
        credentials: {
          accessKeyId: awsAccessKeyId,
          secretAccessKey: awsSecretAccessKey,
        },
      }
    : {}),
});
const db = DynamoDBDocumentClient.from(client);
const TABLE = bookingsTableName;

export type BookingKind = "project_discussion" | "site_walkthrough";
export type BookingVariant = "any" | "ncr" | "outside_ncr";
export type BookingStatus = "pending" | "confirmed" | "failed";

export type BookingRow = {
  razorpayOrderId: string;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
  email: string;
  firstName: string;
  slotIso: string;
  bookingKind: BookingKind;
  variant: BookingVariant;
  // Agreed in the 24 Nov site-updates meeting: these are now mandatory for
  // every paid tier, so the studio always gets the full brief on notify.
  phone?: string;
  projectType?: string;
  projectLocation?: string;
  pinCode?: string;
  siteAddress?: string;
  mapLink?: string;
  amountPaise: number;
  isTest: boolean;
  razorpayPaymentId?: string;
  notifyAttempts?: number;
  notifyLastError?: string;
  confirmedVia?: "browser" | "webhook" | "reconcile";
  // First- and last-touch attribution from the visitor's localStorage
  // snapshots (30-day TTL each). Nested so the Razorpay notes map doesn't
  // overflow its 15-key / 256-char limit — those keep only the booking brief.
  // last-touch is overwritten on every visit that carries a marketing
  // signal, so the newest tagged channel (gbraid / wbraid / fresh gclid)
  // sits alongside the original source.
  firstTouch?: Record<string, string>;
  lastTouch?: Record<string, string>;
};

export type CreatePendingInput = Omit<
  BookingRow,
  "status" | "createdAt" | "updatedAt" | "notifyAttempts"
>;

export async function createPendingBooking(
  input: CreatePendingInput,
): Promise<void> {
  const now = new Date().toISOString();
  const row: BookingRow = {
    ...input,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    notifyAttempts: 0,
  };
  await db.send(
    new PutCommand({
      TableName: TABLE,
      Item: row,
      // Never overwrite an existing confirmed row on an accidental duplicate
      // create-order call. If the order id collides, fail loudly.
      ConditionExpression: "attribute_not_exists(razorpayOrderId)",
    }),
  );
}

export async function getBooking(
  razorpayOrderId: string,
): Promise<BookingRow | null> {
  const res = await db.send(
    new GetCommand({ TableName: TABLE, Key: { razorpayOrderId } }),
  );
  return (res.Item as BookingRow) ?? null;
}

export async function markBookingConfirmed(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  confirmedVia: NonNullable<BookingRow["confirmedVia"]>,
): Promise<void> {
  const now = new Date().toISOString();
  // Idempotent: condition on status != 'confirmed' so the row is updated at
  // most once regardless of how many paths race (webhook, browser, reconcile).
  try {
    await db.send(
      new UpdateCommand({
        TableName: TABLE,
        Key: { razorpayOrderId },
        UpdateExpression:
          "SET #status = :confirmed, updatedAt = :now, razorpayPaymentId = :pid, confirmedVia = :via",
        ConditionExpression: "attribute_exists(razorpayOrderId) AND #status <> :confirmed",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":confirmed": "confirmed",
          ":now": now,
          ":pid": razorpayPaymentId,
          ":via": confirmedVia,
        },
      }),
    );
  } catch (err) {
    // ConditionalCheckFailedException just means someone else won the race or
    // the row doesn't exist yet. Both are benign.
    const name = (err as { name?: string }).name;
    if (name !== "ConditionalCheckFailedException") throw err;
  }
}

export async function recordNotifyFailure(
  razorpayOrderId: string,
  error: string,
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await db.send(
      new UpdateCommand({
        TableName: TABLE,
        Key: { razorpayOrderId },
        UpdateExpression:
          "SET updatedAt = :now, notifyLastError = :err ADD notifyAttempts :one",
        ConditionExpression: "attribute_exists(razorpayOrderId)",
        ExpressionAttributeValues: {
          ":now": now,
          ":err": error.slice(0, 500),
          ":one": 1,
        },
      }),
    );
  } catch {
    // Best-effort — reconcile will catch it on the next pass.
  }
}

export async function listPendingOlderThan(
  minAgeMinutes: number,
  limit = 50,
): Promise<BookingRow[]> {
  const cutoff = new Date(Date.now() - minAgeMinutes * 60_000).toISOString();
  const res = await db.send(
    new QueryCommand({
      TableName: TABLE,
      IndexName: "status-updatedAt-index",
      KeyConditionExpression: "#status = :pending AND updatedAt <= :cutoff",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":pending": "pending", ":cutoff": cutoff },
      Limit: limit,
      ScanIndexForward: true,
    }),
  );
  return (res.Items as BookingRow[]) ?? [];
}

export async function countPendingOlderThan(
  minAgeMinutes: number,
): Promise<number> {
  const cutoff = new Date(Date.now() - minAgeMinutes * 60_000).toISOString();
  const res = await db.send(
    new QueryCommand({
      TableName: TABLE,
      IndexName: "status-updatedAt-index",
      KeyConditionExpression: "#status = :pending AND updatedAt <= :cutoff",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":pending": "pending", ":cutoff": cutoff },
      Select: "COUNT",
    }),
  );
  return res.Count ?? 0;
}

export async function latestConfirmed(): Promise<BookingRow | null> {
  const res = await db.send(
    new QueryCommand({
      TableName: TABLE,
      IndexName: "status-updatedAt-index",
      KeyConditionExpression: "#status = :confirmed",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":confirmed": "confirmed" },
      Limit: 1,
      ScanIndexForward: false,
    }),
  );
  const items = (res.Items as BookingRow[]) ?? [];
  return items[0] ?? null;
}
