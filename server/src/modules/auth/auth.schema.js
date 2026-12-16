import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(100, 'Name must not exceed 100 characters.'),
  email: z.string().trim().email('Invalid email address.').max(254, 'Email is too long.').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must not exceed 128 characters.'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address.').max(254, 'Email is too long.').toLowerCase(),
  password: z
    .string()
    .min(1, 'Password is required.')
    .max(128, 'Password must not exceed 128 characters.'),
});
