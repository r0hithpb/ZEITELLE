import { sendContactEmail } from "../../services/emailService.js";
import { setMessage } from "../../utils/message.js";

// ======================================================
// EDIT THESE: shown on Contact, Privacy and Terms pages
// ======================================================
const SITE = {
    email: "support@zeitelle.com",
    phone: "+91 00000 00000",
    address: "ZEITELLE, Your Street, Your City, Kerala, India",
    hours: "Monday to Saturday, 10:00 AM – 6:00 PM IST",
    jurisdiction: "Thrissur, Kerala"
};

const LAST_UPDATED = "30 November 2026";

const SUBJECTS = [
    "Product enquiry", "Order support", "Cancellation or return",
    "Payment or refund", "Wallet or referral", "Account help", "Other"
];

export const getPrivacyPolicy = (req, res) =>
    res.render("user/privacyPolicy", { site: SITE, lastUpdated: LAST_UPDATED });

export const getTermsOfService = (req, res) =>
    res.render("user/termsOfService", { site: SITE, lastUpdated: LAST_UPDATED });

export const getOurStory = (req, res) =>
    res.render("user/ourStory");

export const getAboutUs = (req, res) =>
    res.render("user/aboutUs");

export const getContactPage = (req, res) =>
    res.render("user/contactUs", { site: SITE, formData: {} });

export const submitContactForm = async (req, res) => {
    try {
        const { name, email, phone, orderId, subject, message, website } = req.body;

        // Honeypot: bots fill this, humans never see it
        if (website) {
            setMessage(res, "success", "Thank you! Your message has been sent.");
            return res.redirect("/contact");
        }

        const formData = {
            name: (name || "").trim(),
            email: (email || "").trim(),
            phone: (phone || "").trim(),
            orderId: (orderId || "").trim(),
            subject: (subject || "").trim(),
            message: (message || "").trim()
        };

        const fail = (text) =>
            res.status(400).render("user/contactUs", {
                site: SITE,
                formData,
                errorMessage: [text],
                successMessage: []
            });

        if (formData.name.length < 2 || formData.name.length > 80) {
            return fail("Please enter your name (2–80 characters).");
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
            return fail("Please enter a valid email address.");
        }
        if (formData.phone && !/^[0-9+\-\s]{7,15}$/.test(formData.phone)) {
            return fail("Please enter a valid phone number.");
        }
        if (!SUBJECTS.includes(formData.subject)) {
            return fail("Please choose a subject.");
        }
        if (formData.message.length < 10 || formData.message.length > 2000) {
            return fail("Your message should be between 10 and 2000 characters.");
        }

        await sendContactEmail(formData);

        setMessage(res, "success", "Thank you! Your message has been sent. We will reply soon.");
        return res.redirect("/contact");

    } catch (error) {
        console.error("Contact form error:", error);
        setMessage(res, "error", "Sorry, we could not send your message. Please try again later.");
        return res.redirect("/contact");
    }
};