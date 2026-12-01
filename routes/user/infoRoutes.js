import express from "express";
import {
    getPrivacyPolicy,
    getTermsOfService,
    getOurStory,
    getAboutUs,
    getContactPage,
    submitContactForm
} from "../../controllers/user/infoController.js";

const router = express.Router();

// Public pages: no authMiddleware, so guests can read them
router.get("/privacy-policy", getPrivacyPolicy);
router.get("/terms-of-service", getTermsOfService);
router.get("/our-story", getOurStory);
router.get("/about-us", getAboutUs);
router.get("/contact", getContactPage);
router.post("/contact", submitContactForm);

export default router;