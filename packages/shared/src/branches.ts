import { z } from 'zod';

export const KUKATPALLY_BRANCH_ID = '00000000-0000-4000-8000-000000000101';
export const MIYAPUR_BRANCH_ID = '00000000-0000-4000-8000-000000000102';

export const CANONICAL_BRANCHES = [
  {
    id: KUKATPALLY_BRANCH_ID,
    slug: 'kukatpally',
    name: 'Ruchiloka Café — Kukatpally',
    shortName: 'Kukatpally',
    locationLabel: 'Road No. 25, Vivekananda Nagar, Kukatpally, Hyderabad',
    address: '174, Rd Number 25, Vivekananda Nagar, Kukatpally, Hyderabad, Telangana 500072',
    phone: '+91 91216 78449',
    email: 'ruchiloka.in@gmail.com',
    isActive: true,
    isDefault: true,
  },
  {
    id: MIYAPUR_BRANCH_ID,
    slug: 'miyapur',
    name: 'Ruchiloka Café — Miyapur',
    shortName: 'Miyapur',
    locationLabel: 'Miyapur, Hyderabad',
    address: 'Miyapur Branch, Hyderabad, Telangana',
    phone: '+91 91216 78449',
    email: 'ruchiloka.in@gmail.com',
    isActive: true,
    isDefault: false,
  },
] as const;

export interface BranchDto {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  locationLabel: string;
  address: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  isDefault: boolean;
  staffCount?: number;
  productCount?: number;
  createdAt: string;
  updatedAt: string;
}

export const CreateBranchSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Branch slug must use lowercase letters, numbers, and hyphens')
    .min(2)
    .max(60),
  name: z.string().trim().min(2, 'Branch name is required').max(120),
  shortName: z.string().trim().min(2, 'Short name is required').max(40),
  locationLabel: z.string().trim().min(2, 'Location label is required').max(160),
  address: z.string().trim().min(4, 'Address is required').max(400),
  phone: z.string().trim().max(30).optional().nullable().or(z.literal('')),
  email: z.string().trim().email('Valid email required').optional().nullable().or(z.literal('')),
  isActive: z.boolean().default(true),
});

export const UpdateBranchSchema = CreateBranchSchema.omit({ slug: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one branch field to update');
