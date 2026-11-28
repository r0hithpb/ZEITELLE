const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

/**
 * Calculates the offer price for one cart / order item.
 *
 * @param {number} unitPrice  Product price stored in the database
 * @param {number} quantity   Quantity purchased
 * @param {object|null} offer Best offer from getBestOffersForProducts()
 *                            ({ _id, offerName, offerType, discountPercentage })
 */
export const calculateItemOfferPrice = (unitPrice, quantity = 1, offer = null) => {
    const price = round2(Number(unitPrice) || 0);
    const qty = Math.max(1, Number(quantity) || 1);

    const percentage = offer ? Number(offer.discountPercentage) || 0 : 0;
    const hasOffer = Boolean(offer) && percentage > 0;

    const discountPerUnit = hasOffer
        ? Math.min(price, round2((price * percentage) / 100))
        : 0;

    const finalUnitPrice = round2(price - discountPerUnit);

    return {
        quantity: qty,

        originalUnitPrice: price,
        discountPerUnit,
        finalUnitPrice,

        originalTotal: round2(price * qty),
        discountTotal: round2(discountPerUnit * qty),
        finalTotal: round2(finalUnitPrice * qty),

        discountPercentage: hasOffer ? percentage : 0,

        // Saved into the order item (offerName, offerDiscountPercentage, ...)
        appliedOffer: hasOffer
            ? {
                  offerId: offer._id,
                  offerName: offer.offerName,
                  offerType: offer.offerType || "product",
                  discountPercentage: percentage
              }
            : null
    };
};