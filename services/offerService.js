import mongoose from "mongoose";
import Offer from "../models/offerModel.js";
import Product from "../models/productModel.js";
import Category from "../models/categoryModel.js";

// ========================================
// HELPERS
// ========================================

const normalize = (value) => String(value || "").trim().toLowerCase();

// Date inputs ("YYYY-MM-DD") for the end date mean the END of that day
const parseDate = (value, endOfDay = false) => {
    if (!value) return null;

    if (value instanceof Date) return value;

    const text = String(value).trim();

    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        return new Date(`${text}${endOfDay ? "T23:59:59.999" : "T00:00:00"}`);
    }

    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
};

const validateOfferData = async (data) => {
    const offerName = String(data.offerName || "").trim();

    if (offerName.length < 1 || offerName.length > 100) {
        throw new Error(
            "Please enter a valid offer name (maximum 100 characters)."
        );
    }

    const offerType = data.offerType === "category" ? "category" : "product";

    const discount = Number(data.discountPercentage);

    if (!Number.isFinite(discount) || discount < 1 || discount > 90) {
        throw new Error("Discount must be between 1% and 90%.");
    }

    const startDate = parseDate(data.startDate);
    const endDate = parseDate(data.endDate, true);

    if (!startDate) {
        throw new Error("Please select a valid start date.");
    }

    if (!endDate) {
        throw new Error("Please select a valid end date.");
    }

    if (endDate <= startDate) {
        throw new Error("End date must be after start date.");
    }

    let product = null;
    let category = null;

    if (offerType === "product") {
        if (!mongoose.isValidObjectId(data.product)) {
            throw new Error("Please select a valid product.");
        }

        const productExists = await Product.exists({
            _id: data.product,
            isDeleted: false
        });

        if (!productExists) {
            throw new Error("The selected product is unavailable.");
        }

        product = data.product;
    } else {
        if (!mongoose.isValidObjectId(data.category)) {
            throw new Error("Please select a valid category.");
        }

        const categoryExists = await Category.exists({
            _id: data.category
        });

        if (!categoryExists) {
            throw new Error("The selected category is unavailable.");
        }

        category = data.category;
    }

    return {
        offerName,
        offerType,
        product,
        category,
        discountPercentage: discount,
        startDate,
        endDate,
        isActive: data.isActive !== false
    };
};

// ========================================
// CRUD
// ========================================

export const createOffer = async (data) => {
    const clean = await validateOfferData(data);

    const offer = new Offer({
        offerName: clean.offerName,
        offerType: clean.offerType,
        discountPercentage: clean.discountPercentage,
        startDate: clean.startDate,
        endDate: clean.endDate,
        isActive: clean.isActive,
        ...(clean.offerType === "product"
            ? { product: clean.product }
            : { category: clean.category })
    });

    return offer.save();
};

export const updateOffer = async (id, data) => {
    const offer = await Offer.findById(id);

    if (!offer) {
        throw new Error("Offer not found.");
    }

    const clean = await validateOfferData(data);

    offer.offerName = clean.offerName;
    offer.offerType = clean.offerType;
    offer.discountPercentage = clean.discountPercentage;
    offer.startDate = clean.startDate;
    offer.endDate = clean.endDate;
    offer.isActive = clean.isActive;

    // Switching type clears the other target
    offer.product = clean.offerType === "product" ? clean.product : undefined;
    offer.category = clean.offerType === "category" ? clean.category : undefined;

    return offer.save();
};

export const toggleOfferStatus = async (id, isActive) => {
    const offer = await Offer.findByIdAndUpdate(
        id,
        { isActive: Boolean(isActive) },
        { new: true }
    );

    if (!offer) {
        throw new Error("Offer not found.");
    }

    return offer;
};

export const deleteOffer = async (id) => {
    const offer = await Offer.findByIdAndDelete(id);

    if (!offer) {
        throw new Error("Offer not found.");
    }

    return offer;
};

export const getAllOffers = async () => {
    return Offer.find()
        .populate("product", "productName")
        .populate("category", "name")
        .sort({ createdAt: -1 })
        .lean();
};

export const getOfferById = async (id) => {
    const offer = await Offer.findById(id)
        .populate("product", "productName")
        .populate("category", "name")
        .lean();

    if (!offer) {
        throw new Error("Offer not found.");
    }

    return offer;
};

// ========================================
// BEST OFFER (LARGER OF PRODUCT / CATEGORY)
// ========================================

const pickLargest = (offers = []) =>
    offers.reduce(
        (best, offer) =>
            !best || offer.discountPercentage > best.discountPercentage
                ? offer
                : best,
        null
    );

/**
 * Returns Map<productId string, offer> with the best ACTIVE offer
 * for every product: the larger of the product offer and category offer.
 * If both are equal, the product-specific offer wins.
 *
 * Products must contain at least { _id, category }.
 */
export const getBestOffersForProducts = async (products = []) => {
    const result = new Map();

    const validProducts = (products || []).filter(
        product => product && product._id
    );

    if (validProducts.length === 0) return result;

    const now = new Date();

    const activeWindow = {
        isActive: true,
        startDate: { $lte: now },
        endDate: { $gte: now }
    };

    // Category name -> category id (product.category stores the NAME)
    const categories = await Category.find().select("name").lean();

    const categoryIdByName = new Map(
        categories.map(category => [
            normalize(category.name),
            category._id.toString()
        ])
    );

    const productIds = validProducts.map(product => product._id);

    const categoryIds = [
        ...new Set(
            validProducts
                .map(product => categoryIdByName.get(normalize(product.category)))
                .filter(Boolean)
        )
    ];

    const [productOffers, categoryOffers] = await Promise.all([
        Offer.find({
            ...activeWindow,
            offerType: { $ne: "category" },
            product: { $in: productIds }
        }).lean(),

        categoryIds.length
            ? Offer.find({
                  ...activeWindow,
                  offerType: "category",
                  category: { $in: categoryIds }
              }).lean()
            : []
    ]);

    // Group offers
    const productOfferMap = new Map();
    productOffers.forEach(offer => {
        const key = offer.product.toString();
        if (!productOfferMap.has(key)) productOfferMap.set(key, []);
        productOfferMap.get(key).push(offer);
    });

    const categoryOfferMap = new Map();
    categoryOffers.forEach(offer => {
        const key = offer.category.toString();
        if (!categoryOfferMap.has(key)) categoryOfferMap.set(key, []);
        categoryOfferMap.get(key).push(offer);
    });

    validProducts.forEach(product => {
        const productId = product._id.toString();

        const bestProductOffer = pickLargest(
            productOfferMap.get(productId)
        );

        const categoryId = categoryIdByName.get(normalize(product.category));

        const bestCategoryOffer = categoryId
            ? pickLargest(categoryOfferMap.get(categoryId))
            : null;

        let best = null;

        if (bestProductOffer && bestCategoryOffer) {
            best =
                bestCategoryOffer.discountPercentage >
                bestProductOffer.discountPercentage
                    ? bestCategoryOffer
                    : bestProductOffer;
        } else {
            best = bestProductOffer || bestCategoryOffer;
        }

        if (best) {
            result.set(productId, {
                _id: best._id,
                offerName: best.offerName,
                offerType: best.offerType || "product",
                discountPercentage: best.discountPercentage
            });
        }
    });

    return result;
};