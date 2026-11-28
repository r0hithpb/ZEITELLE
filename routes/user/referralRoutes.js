
import express from "express";

import {
    captureReferralLink
} from "../../controllers/user/referralController.js";

const router = express.Router();

// Capture referral link
router.get("/refer/:token", captureReferralLink);

export default router;