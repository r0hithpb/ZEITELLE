import mongoose from "mongoose";

import Cart from "../../models/cartModel.js";
import Product from "../../models/productModel.js";
import Wishlist from "../../models/wishlistModel.js";

import { setMessage } from "../../utils/message.js";
import { calculateOrderPricing } from "../../services/orderPricingService.js";
import { applyOffersToOrderItems } from "../../services/orderOfferService.js";
import { stockMessage, variantLabel } from "../../utils/stockMessage.js";



// ========================================
// NORMALIZE CASE DIAMETER
// ========================================

const normalizeDiameter = (value) => {
    const diameter = Number(
        String(value ?? "")
            .trim()
            .replace(/\s*mm$/i, "")
            .trim()
    );

    return Number.isFinite(diameter) ? diameter : null;
};


// ========================================
// GET VARIANT STOCK
// ========================================

const getVariantStock = (product, size) => {
    const selectedDiameter = normalizeDiameter(size);

    if (selectedDiameter === null) {
        return null;
    }

    const variant = (product.variants || []).find(
        variant =>
            Number(variant.caseDiameter) === selectedDiameter
    );

    return variant ? Number(variant.stock) : null;
};


// ========================================
// DISPLAY CART
// ========================================




export const getCart = async (req, res) => {
    try {
        const cart = await Cart.findOne({
            user: req.userId
        }).populate("items.product");

        if (!cart) {
            return res.render("user/cart", {
                cart: { items: [] },
                items: [],
                unavailableItems: [],
                pricing: calculateOrderPricing([])
            });
        }

        const allItems = cart.items || [];

        const unavailableItems = allItems.filter(item => {
            return (
                !item.product ||
                item.product.isDeleted === true
            );
        });

        const items = allItems.filter(item => {
            return (
                item.product &&
                item.product.isDeleted !== true
            );
        });

        // Apply active product-specific offers
        const itemsWithOffers = await applyOffersToOrderItems(items);

        // Calculate cart pricing after applying product offers
        const pricing = calculateOrderPricing(itemsWithOffers);

        return res.render("user/cart", {
            cart,
            items: itemsWithOffers,
            unavailableItems,
            pricing
        });

    } catch (error) {
        console.error("Get cart error:", error);

        return res.status(500).send(
            "Unable to load cart. Check the server terminal."
        );
    }
};





// ========================================
// ADD PRODUCT TO CART
// ========================================

export const addToCart = async (req, res) => {
    try {
        const { productId, size, returnTo } = req.body;

        const requestedQuantity = Number(req.body.quantity || 1);
        const selectedDiameter = normalizeDiameter(size);

        if (!mongoose.isValidObjectId(productId)) {
            setMessage(res, "error", "Invalid product.");
            return res.redirect("/products");
        }

        if (
            !Number.isSafeInteger(requestedQuantity) ||
            requestedQuantity < 1
        ) {
            setMessage(res, "error", "Please select a valid quantity.");
            return res.redirect(`/products/${productId}`);
        }

        if (selectedDiameter === null) {
            setMessage(res, "error", "Please select a valid case diameter.");
            return res.redirect(`/products/${productId}`);
        }

        const product = await Product.findOne({
            _id: productId,
            isDeleted: false
        });

        if (!product) {
            setMessage(res, "error", "This product is unavailable.");
            return res.redirect("/products");
        }

        // Check stock for the selected case diameter
        const variantStock = getVariantStock(product, selectedDiameter);

        if (variantStock === null || variantStock <= 0) {
            setMessage(
                res,
                "error",
                stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: variantStock === null ? 0 : variantStock
                })
            );
            return res.redirect(`/products/${productId}`);
        }

        if (requestedQuantity > variantStock) {
            setMessage(
                res,
                "error",
                stockMessage({
                    productName: product.productName,
                    diameter: selectedDiameter,
                    available: variantStock
                })
            );
            return res.redirect(`/products/${productId}`);
        }

        // Find or create the customer's cart
        let cart = await Cart.findOne({
            user: req.userId
        });

        if (!cart) {
            cart = new Cart({
                user: req.userId,
                items: []
            });
        }

        // Find the same product with the same case diameter
        const existingItem = cart.items.find(item =>
            item.product.toString() === product._id.toString() &&
            normalizeDiameter(item.size) === selectedDiameter
        );

        let successMessage = "Product added to your cart.";

        // Update existing item OR add a new item
        if (existingItem) {

            const currentQuantity = Number(existingItem.quantity);
            const newQuantity = currentQuantity + requestedQuantity;

            if (currentQuantity >= variantStock) {
                setMessage(
                    res,
                    "error",
                    `You already have the maximum available quantity (${variantStock}) of ${variantLabel(product.productName, selectedDiameter)} in your cart.`
                );

                return res.redirect("/cart");
            }

            if (newQuantity > variantStock) {
                existingItem.quantity = variantStock;

                successMessage =
                    `Your cart quantity for ${variantLabel(product.productName, selectedDiameter)} has been limited to ${variantStock} because of available stock.`;
            } else {
                existingItem.quantity = newQuantity;
            }

        } else {

            cart.items.push({
                product: product._id,
                quantity: requestedQuantity,
                size: String(selectedDiameter)
            });

        }

        // Save the cart exactly once
        await cart.save();

        // Remove the product from the customer's wishlist
        try {
            await Wishlist.updateOne(
                { user: req.userId },
                {
                    $pull: {
                        products: {
                            product: product._id
                        }
                    }
                }
            );
        } catch (wishlistError) {
            console.error("Wishlist cleanup error:", wishlistError);
        }

        setMessage(res, "success", successMessage);



        // Redirect Buy Now requests to the separate checkout
if (returnTo === "buy-now") {

    return res.redirect(
        `/orders/buy-now?productId=${encodeURIComponent(productId)}&size=${encodeURIComponent(String(selectedDiameter))}&quantity=${encodeURIComponent(String(requestedQuantity))}`
    );

}

// Normal Add to Cart redirect
return res.redirect("/cart");




    } catch (error) {

        console.error("ADD TO CART ERROR:", error);

        setMessage(
            res,
            "error",
            "Unable to add this product to your cart."
        );

        return res.redirect("/products");
    }
};


// ========================================
// UPDATE CART QUANTITY
// ========================================

export const updateCartQuantity = async (req, res) => {
    try {
        const { itemId } = req.params;
        const quantity = Number(req.body.quantity);

        if (!mongoose.isValidObjectId(itemId)) {
            setMessage(res, "error", "Invalid cart item.");
            return res.redirect("/cart");
        }

        if (
            !Number.isSafeInteger(quantity) ||
            quantity < 1
        ) {
            setMessage(
                res,
                "error",
                "Quantity must be a whole number greater than zero."
            );
            return res.redirect("/cart");
        }

        const cart = await Cart.findOne({ user: req.userId });

        if (!cart) {
            setMessage(res, "error", "Your cart is empty.");
            return res.redirect("/cart");
        }

        const cartItem = cart.items.id(itemId);

        if (!cartItem) {
            setMessage(res, "error", "Cart item not found.");
            return res.redirect("/cart");
        }

        const product = await Product.findOne({
            _id: cartItem.product,
            isDeleted: false
        });

        if (!product) {
            setMessage(
                res,
                "error",
                "This timepiece is no longer available."
            );
            return res.redirect("/cart");
        }

        // Check stock for this exact diameter
        const selectedDiameter = normalizeDiameter(cartItem.size);
        const variantStock = getVariantStock(product, cartItem.size);

        if (
            selectedDiameter === null ||
            variantStock === null
        ) {
            setMessage(
                res,
                "error",
                "The selected case diameter is unavailable. Please remove this item and add it again."
            );
            return res.redirect("/cart");
        }

        if (variantStock <= 0) {
            setMessage(
                res,
                "error",
                `The ${selectedDiameter} mm variant is out of stock.`
            );
            return res.redirect("/cart");
        }

        if (quantity > variantStock) {
            setMessage(
                res,
                "error",
                `Only ${variantStock} unit(s) are available for the ${selectedDiameter} mm variant.`
            );
            return res.redirect("/cart");
        }

        cartItem.quantity = quantity;

        await cart.save();

        setMessage(
            res,
            "success",
            "Cart quantity updated successfully."
        );

        return res.redirect("/cart");

    } catch (error) {
        console.error("Update cart quantity error:", error);

        setMessage(
            res,
            "error",
            "Unable to update cart quantity."
        );

        return res.redirect("/cart");
    }
};


// ========================================
// REMOVE PRODUCT FROM CART
// ========================================

export const removeFromCart = async (req, res) => {
    try {
        const { itemId } = req.params;

        if (!mongoose.isValidObjectId(itemId)) {
            setMessage(res, "error", "Invalid cart item.");
            return res.redirect("/cart");
        }

        const cart = await Cart.findOne({
            user: req.userId
        });

        if (!cart) {
            setMessage(res, "error", "Your cart is empty.");
            return res.redirect("/cart");
        }

        const itemExists = cart.items.some(
            item => item._id.toString() === itemId
        );

        if (!itemExists) {
            setMessage(res, "error", "Cart item not found.");
            return res.redirect("/cart");
        }

        cart.items = cart.items.filter(
            item => item._id.toString() !== itemId
        );

        await cart.save();

        setMessage(res, "success", "Item removed from your cart.");

        return res.redirect("/cart");

    } catch (error) {
        console.error("Remove from cart error:", error);

        setMessage(res, "error", "Unable to remove the item.");

        return res.redirect("/cart");
    }
};