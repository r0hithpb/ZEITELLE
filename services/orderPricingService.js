
const FREE_SHIPPING_THRESHOLD = 10000;
const TAX_RATE = 18;
const DELIVERY_CHARGE = 100;

export const calculateOrderPricing = (
    items,
    couponDiscount = 0
) => {
    const subtotal = items.reduce((total, item) => {
        const price = Number(item.product.price) || 0;
        const quantity = Number(item.quantity) || 0;

        return total + price * quantity;
    }, 0);

    const originalTotal = items.reduce((total, item) => {
        const sellingPrice = Number(item.product.price) || 0;

        const originalPrice =
            Number(item.product.orginalPrice) > sellingPrice
                ? Number(item.product.orginalPrice)
                : sellingPrice;

        return total + originalPrice * Number(item.quantity);
    }, 0);

    const discount = originalTotal - subtotal;

    // Tax is already included in the product price.
    const taxAmount = subtotal > 0
        ? Math.round(subtotal * TAX_RATE / (100 + TAX_RATE))
        : 0;

    // Validate coupon discount.
    const validCouponDiscount = Math.min(
        Math.max(Number(couponDiscount) || 0, 0),
        subtotal
    );

    // Shipping eligibility remains based on the original selling-price subtotal.
    const shippingCharge =
        subtotal > 0 && subtotal < FREE_SHIPPING_THRESHOLD
            ? DELIVERY_CHARGE
            : 0;

    // Coupon discount is deducted from the payable amount.
    // Tax is informational and is not added again.
    const totalAmount =
        subtotal - validCouponDiscount + shippingCharge;

    return {
        originalTotal,
        subtotal,
        discount,
        couponDiscount: validCouponDiscount,
        taxRate: TAX_RATE,
        taxAmount,
        shippingCharge,
        freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
        totalAmount
    };
};
