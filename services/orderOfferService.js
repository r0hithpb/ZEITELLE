import { getBestOffersForProducts } from "./offerService.js";
import { calculateItemOfferPrice } from "../utils/offerPricing.js";

/**
 * Attach the best active offer (product or category, whichever is larger) to cart items.
 * Does not modify the original product prices in the database.
 */
export const applyOffersToOrderItems = async (items) => {
    if (!Array.isArray(items) || items.length === 0) {
        return [];
    }

    // Best offer per product: the larger of the product offer and category offer
    const offerMap = await getBestOffersForProducts(
        items
            .filter(item => item.product?._id)
            .map(item => item.product)
    );

    return items.map(item => {
        const plainItem = typeof item.toObject === "function"
            ? item.toObject()
            : { ...item };

        const product = item.product;
        const productId = product?._id?.toString();

        const offer = productId
            ? offerMap.get(productId) || null
            : null;

        const offerPricing = calculateItemOfferPrice(
            product?.price,
            item.quantity,
            offer
        );

        return {
            ...plainItem,
            offerPricing
        };
    });
};