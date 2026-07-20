import { z } from "zod";
import { jobTypes } from "./types.js";

export const paperInputSchema = z.object({
  title: z.string().min(1),
  abstract: z.string().optional(),
  pdfUrl: z.string().url().optional(),
  pdfText: z.string().optional(),
  sourceFileName: z.string().optional(),
  sourceFileType: z.enum(["pdf", "doc", "docx", "txt"]).optional(),
  sourceFilePath: z.string().optional(),
  highlights: z.array(z.string()).optional(),
  audience: z.string().optional(),
  language: z.enum(["zh-CN", "en"]).default("zh-CN"),
  posterOptions: z
    .object({
      templateId: z.string().optional(),
      style: z.string().optional(),
    })
    .optional(),
});

export const createJobSchema = z.object({
  jobType: z.enum(jobTypes),
  userId: z.string().min(1).default("demo-user"),
  paper: paperInputSchema,
});

export const creditActionSchema = z.object({
  userId: z.string().min(1),
  amount: z.number().int().positive(),
  remark: z.string().min(1).max(120).optional(),
});

export const creditUserSchema = z.object({
  userId: z.string().min(1).default("demo-user"),
  nickname: z.string().min(1).max(80).optional(),
});

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  username: z.string().trim().min(2).max(40),
  password: z.string().min(6).max(128),
});

export const loginSchema = z.object({
  account: z.string().trim().min(1),
  password: z.string().min(6).max(128),
});

export const paymentOrderSchema = z.object({
  userId: z.string().min(1),
  packageId: z.string().min(1),
  paymentMethod: z.enum(["wechat", "alipay", "bank_card"]),
});

export const paymentConfirmSchema = z.object({
  userId: z.string().min(1),
  orderId: z.string().min(1),
});

export type CreateJobRequest = z.infer<typeof createJobSchema>;
export type CreditActionRequest = z.infer<typeof creditActionSchema>;
export type CreditUserRequest = z.infer<typeof creditUserSchema>;
export type RegisterRequest = z.infer<typeof registerSchema>;
export type LoginRequest = z.infer<typeof loginSchema>;
export type PaymentOrderRequest = z.infer<typeof paymentOrderSchema>;
export type PaymentConfirmRequest = z.infer<typeof paymentConfirmSchema>;
