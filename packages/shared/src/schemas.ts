import { z } from "zod";
import { validateFileName } from "./files.ts";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(200, "Password is too long");
export const displayNameSchema = z.string().trim().min(1, "Display name is required").max(40, "Keep it under 40 characters");

export const registerSchema = z.object({ email: emailSchema, password: passwordSchema, displayName: displayNameSchema });
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, "Password is required").max(200) });
export const updateMeSchema = z.object({ displayName: displayNameSchema });
export const forgotSchema = z.object({ email: emailSchema });
export const resetSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });

export const roomCreateSchema = z.object({
  name: z.string().trim().min(1, "Room name is required").max(60),
  visibility: z.enum(["public", "private"]).default("private"),
  template: z.enum(["blank", "javascript", "python", "interview"]).default("javascript"),
});
export const roomUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  visibility: z.enum(["public", "private"]).optional(),
});

export const inviteCreateSchema = z.object({
  role: z.enum(["editor", "viewer"]),
  expiresInHours: z.number().int().min(1).max(24 * 30).default(72),
  maxRedemptions: z.number().int().min(1).max(100).default(5),
});
export const inviteRedeemSchema = z.object({ token: z.string().min(20).max(200) });
export const memberRoleSchema = z.object({ role: z.enum(["editor", "viewer"]) });

const fileName = z.string().superRefine((v, ctx) => {
  const err = validateFileName(v);
  if (err) ctx.addIssue({ code: "custom", message: err });
});
export const fileCreateSchema = z.object({
  name: fileName,
  kind: z.enum(["file", "folder"]),
  parentId: z.string().min(1).nullable().default(null),
  content: z.string().max(500_000).optional(),
});
export const fileUpdateSchema = z.object({
  name: fileName.optional(),
  parentId: z.string().min(1).nullable().optional(),
});

export const versionCreateSchema = z.object({ label: z.string().trim().min(1, "Give the version a name").max(80) });
export const restoreSchema = z.object({ checkpointId: z.string().min(1) });

export const chatSendSchema = z.object({
  roomId: z.string().min(1),
  text: z.string().trim().min(1, "Message is empty").max(2000, "Message is too long"),
  clientId: z.string().min(1).max(64),
});

export const testCaseSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  input: z.string().max(10_000),
  expected: z.string().max(10_000),
  hidden: z.boolean().optional(),
});

export const runCreateSchema = z.object({
  roomId: z.string().min(1),
  fileId: z.string().min(1),
  withTests: z.boolean().default(false),
});

export const interviewCreateSchema = z.object({
  title: z.string().trim().min(1).max(100),
  prompt: z.string().trim().min(1).max(20_000),
  durationMinutes: z.number().int().min(5).max(240),
  functionName: z.string().trim().regex(/^[A-Za-z_$][\w$]*$/, "Use a valid JavaScript function name").max(60).default("solve"),
  testCases: z.array(testCaseSchema).max(30).default([]),
  allowAi: z.boolean().default(false),
  allowRun: z.boolean().default(true),
  difficulty: z.enum(["easy", "medium", "hard"]).nullable().default(null),
  questionId: z.string().max(60).nullable().default(null),
  language: z.enum(["javascript", "python"]).default("javascript"),
});
export const interviewUpdateSchema = z.object({
  action: z.enum(["start", "pause", "resume", "end"]).optional(),
  allowAi: z.boolean().optional(),
  allowRun: z.boolean().optional(),
  prompt: z.string().trim().min(1).max(20_000).optional(),
  testCases: z.array(testCaseSchema).max(30).optional(),
  hostNotes: z.string().max(20_000).optional(),
});

export const demoScenarioSchema = z.enum(["collab", "interview", "viewer"]);
export type DemoScenario = z.infer<typeof demoScenarioSchema>;
export const demoStartSchema = z.object({ scenario: demoScenarioSchema, displayName: displayNameSchema.optional() });
export const guestJoinSchema = z.object({ displayName: displayNameSchema.optional() });
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(200) });
export const upgradeGuestSchema = z.object({ email: emailSchema, password: passwordSchema, displayName: displayNameSchema });
export const roomSettingsSchema = z.object({ recordPlayback: z.boolean() });

export const aiExplainSchema = z.object({
  roomId: z.string().min(1),
  fileId: z.string().min(1),
  code: z.string().min(1, "Select some code first").max(12_000, "Select at most 12,000 characters"),
  language: z.string().max(30),
  consent: z.literal(true, { message: "Confirm before sending code to the AI provider" }),
});

export const githubTreeSchema = z.object({
  repo: z.string().trim().regex(/^[\w.-]+\/[\w.-]+$/, "Use the owner/name format"),
  ref: z.string().trim().max(100).optional(),
});
export const githubImportSchema = z.object({
  repo: z.string().trim().regex(/^[\w.-]+\/[\w.-]+$/),
  ref: z.string().trim().max(100).optional(),
  paths: z.array(z.string().min(1).max(400)).min(1).max(25),
  replaceExisting: z.boolean().default(false),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type RoomCreateInput = z.infer<typeof roomCreateSchema>;
export type InterviewCreateInput = z.infer<typeof interviewCreateSchema>;
