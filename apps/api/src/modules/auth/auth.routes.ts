import { Router } from 'express';
import { asyncHandler } from '../../lib/errors';
import { SESSION_COOKIE_NAME } from '../../middleware/auth';
import { prisma } from '../../lib/prisma';
import { getSessionCookieOptions, toAuthUserDto } from './auth.service';

export const authRouter = Router();

authRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    res.json({
      success: true,
      data: {
        user: req.currentUser ? toAuthUserDto(req.currentUser) : null,
      },
    });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    if (req.sessionId) {
      await prisma.session.delete({ where: { id: req.sessionId } }).catch(() => undefined);
    }
    const cookieOpts = getSessionCookieOptions();
    res.clearCookie(SESSION_COOKIE_NAME, {
      path: cookieOpts.path,
      domain: cookieOpts.domain,
      httpOnly: true,
      secure: cookieOpts.secure,
      sameSite: cookieOpts.sameSite,
    });
    res.json({ success: true, data: { success: true } });
  })
);
