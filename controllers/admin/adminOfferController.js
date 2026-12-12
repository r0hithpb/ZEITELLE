import mongoose from "mongoose";
import Product from "../../models/productModel.js";
import Category from "../../models/categoryModel.js";
import { setMessage, getFlash } from "../../utils/message.js";

import {
    createOffer,
    updateOffer,
    toggleOfferStatus as changeOfferStatus,
    deleteOffer as removeOffer,
    getAllOffers,
    getOfferById
} from "../../services/offerService.js";

const redirectWithMessage = (
    res,
    type,
    message,
    path = "/admin/offers"
) => {
    // The message travels in a one-time cookie, never in the URL
    setMessage(res, type, message);

    return res.redirect(path);
};

// Active categories for the category dropdown
const getActiveCategories = () => {
    return Category.find({ isActive: true })
        .select("name")
        .sort({ name: 1 })
        .lean();
};

const getOfferFormData = (body = {}) => {
    return {
        offerName: String(body.offerName || "").trim(),
        offerType: body.offerType === "category" ? "category" : "product",
        product: String(body.product || "").trim(),
        category: String(body.category || "").trim(),
        discountPercentage: Number(body.discountPercentage),
        startDate: body.startDate,
        endDate: body.endDate,
        isActive:
            body.isActive === "on" ||
            body.isActive === "true"
    };
};

// ========================================
// GET OFFERS PAGE
// ========================================

export const getOffers = async (req, res) => {
    try {
        const offers = await getAllOffers();

        const totalOffers = offers.length;
        const activeOffers = offers.filter(
            offer => offer.isActive
        ).length;

        const inactiveOffers = totalOffers - activeOffers;

        return res.render("admin/offers", {
            offers,
            totalOffers,
            activeOffers,
            inactiveOffers,
            message: getFlash(res).message,
            messageType: getFlash(res).messageType
        });

    } catch (error) {
        console.error("Get offers error:", error);

        return res.status(500).send(
            "Unable to load offers. Please try again."
        );
    }
};

// ========================================
// GET ADD OFFER PAGE
// ========================================

export const getAddOffer = async (req, res) => {
    try {
        const [products, categories] = await Promise.all([
            Product.find({
                isDeleted: false
            })
                .select("productName price orginalPrice")
                .sort({ productName: 1 })
                .lean(),
            getActiveCategories()
        ]);

        return res.render("admin/addOffer", {
            products,
            categories,
            message: getFlash(res).message,
            messageType: getFlash(res).messageType
        });

    } catch (error) {
        console.error("Get add offer error:", error);

        return redirectWithMessage(
            res,
            "error",
            "Unable to load the add offer page."
        );
    }
};

// ========================================
// ADD NEW OFFER
// ========================================

export const addOffer = async (req, res) => {
    try {
        const data = getOfferFormData(req.body);

        await createOffer(data);

        return redirectWithMessage(
            res,
            "success",
            "Product offer created successfully."
        );

    } catch (error) {
        console.error("Add offer error:", error);

        return redirectWithMessage(
            res,
            "error",
            error.message || "Unable to create offer.",
            "/admin/offers/add"
        );
    }
};

// ========================================
// GET EDIT OFFER PAGE
// ========================================

export const getEditOffer = async (req, res) => {
    const editPath = `/admin/offers/edit/${req.params.id}`;

    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid offer."
            );
        }

        const [offer, products, categories] = await Promise.all([
            getOfferById(req.params.id),
            Product.find({ isDeleted: false })
                .select("productName price orginalPrice")
                .sort({ productName: 1 })
                .lean(),
            getActiveCategories()
        ]);

        return res.render("admin/editOffer", {
            offer,
            products,
            categories,
            message: getFlash(res).message,
            messageType: getFlash(res).messageType
        });

    } catch (error) {
        console.error("Get edit offer error:", error);

        return redirectWithMessage(
            res,
            "error",
            error.message || "Unable to load offer."
        );
    }
};

// ========================================
// UPDATE OFFER
// ========================================

export const editOffer = async (req, res) => {
    const editPath = `/admin/offers/edit/${req.params.id}`;
    const data = getOfferFormData(req.body);

    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid offer."
            );
        }


        await updateOffer(req.params.id, data);

        return redirectWithMessage(
            res,
            "success",
            "Product offer updated successfully."
        );

    } catch (error) {
        console.error("Edit offer error:", error);

        try {
            const [offer, products, categories] = await Promise.all([
                getOfferById(req.params.id),
                Product.find({ isDeleted: false })
                    .select("productName price orginalPrice")
                    .sort({ productName: 1 })
                    .lean(),
                getActiveCategories()
            ]);

            const errorMessage = error.message || "Unable to update offer.";

            const fieldErrors = {};

            // Offer name validation
            if (/offer name/i.test(errorMessage)) {
                fieldErrors.offerName = errorMessage;
            }

            // Offer type validation
            else if (/offer type/i.test(errorMessage)) {
                fieldErrors.offerType = errorMessage;
            }

            // Category validation
            else if (/category/i.test(errorMessage)) {
                fieldErrors.category = errorMessage;
            }

            // Product validation
            else if (/product/i.test(errorMessage)) {
                fieldErrors.product = errorMessage;
            }

            // Discount validation
            else if (/discount/i.test(errorMessage)) {
                fieldErrors.discountPercentage = errorMessage;
            }

            // Date validation
            else if (/date/i.test(errorMessage)) {
                if (/end date must be after start date/i.test(errorMessage)) {
                    fieldErrors.endDate = errorMessage;
                } else {
                    fieldErrors.startDate = errorMessage;
                    fieldErrors.endDate = errorMessage;
                }
            }

            return res.status(400).render("admin/editOffer", {
                offer,
                products,
                categories,
                message: Object.keys(fieldErrors).length
                    ? ""
                    : errorMessage,
                messageType: "error",
                fieldErrors,
                formData: data
            });

        } catch (renderError) {
            console.error("Reload edit offer error:", renderError);

            return redirectWithMessage(
                res,
                "error",
                error.message || "Unable to update offer.",
                editPath
            );
        }
    }
};

// ========================================
// TOGGLE OFFER STATUS
// ========================================

export const toggleOfferStatus = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid offer."
            );
        }

        const offer = await getOfferById(req.params.id);

        await changeOfferStatus(
            req.params.id,
            !offer.isActive
        );

        const message = !offer.isActive
            ? "Offer activated successfully."
            : "Offer deactivated successfully.";

        return redirectWithMessage(
            res,
            "success",
            message
        );

    } catch (error) {
        console.error("Toggle offer status error:", error);

        return redirectWithMessage(
            res,
            "error",
            error.message || "Unable to change offer status."
        );
    }
};

// ========================================
// DELETE OFFER
// ========================================

export const deleteOffer = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid offer."
            );
        }

        await removeOffer(req.params.id);

        return redirectWithMessage(
            res,
            "success",
            "Offer deleted successfully."
        );

    } catch (error) {
        console.error("Delete offer error:", error);

        return redirectWithMessage(
            res,
            "error",
            error.message || "Unable to delete offer."
        );
    }
};