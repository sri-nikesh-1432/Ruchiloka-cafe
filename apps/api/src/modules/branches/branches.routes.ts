import { Router } from 'express';
import { z } from 'zod';
import { CreateBranchSchema, UpdateBranchSchema } from '@ruchiloka/shared';
import { asyncHandler, HttpError } from '../../lib/errors';
import { requirePermission, requireStaffAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import {
  createBranch,
  listAuthorizedBranchesForActor,
  listPublicBranches,
  updateBranch,
} from './branches.service';

export const publicBranchesRouter = Router();
export const adminBranchesRouter = Router();

publicBranchesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const branches = await listPublicBranches();
    res.json({ success: true, data: branches });
  })
);

adminBranchesRouter.use(requireStaffAuth);

adminBranchesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const branches = await listAuthorizedBranchesForActor(req.currentUser!);
    res.json({ success: true, data: branches });
  })
);

adminBranchesRouter.post(
  '/',
  requirePermission('branches.manage'),
  validateBody(CreateBranchSchema),
  asyncHandler(async (req, res) => {
    const created = await createBranch({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: created });
  })
);

adminBranchesRouter.patch(
  '/:id',
  requirePermission('branches.manage'),
  validateBody(UpdateBranchSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid branch ID.', 'INVALID_ID');
    }
    const updated = await updateBranch({
      actor: req.currentUser!,
      branchId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);
