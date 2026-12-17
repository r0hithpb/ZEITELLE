import mongoose from "mongoose";
import Wishlist from "../../models/wishlistModel.js";
import Product from "../../models/productModel.js";
import { setMessage } from "../../utils/message.js";
import { getBestOffersForProducts } from "../../services/offerService.js";
import { calculateItemOfferPrice } from "../../utils/offerPricing.js";

// DISPLAY WISHLIST PAGE
export const getWishlist = async (req, res) => {
    try {
        const wishlist = await Wishlist.findOne({
            user: req.userId
        }).populate({
            path: "products.product",
            select: "productName brand category price orginalPrice image isDeleted caseDiameters variants"
        });

        const wishlistProducts = (wishlist?.products || [])
            .filter(entry =>
                entry.product && entry.product.isDeleted !== true
            )
            .map(entry => ({
                ...entry.product.toObject(),
                size: entry.size
            }));

        // Best active offer (larger of product / category offer)
        const offerMap = await getBestOffersForProducts(wishlistProducts);

        const products = wishlistProducts.map(product => {
            const pricing = calculateItemOfferPrice(
                product.price,
                1,
                offerMap.get(product._id.toString()) || null
            );

            return {
                ...product,
                offer: pricing.appliedOffer,
                finalPrice: pricing.finalUnitPrice
            };
        });

        return res.render("user/wishlist", {
            wishlist: wishlist || { products: [] },
            products
        });

    } catch (error) {
        console.error("Get wishlist error:", error);
        return res.status(500).send("Unable to load your wishlist.");
    }
};


// GET WISHLIST PRODUCT IDS

export const getWishlistIds = async (req, res) => {
    try {
        const wishlist = await Wishlist.findOne({
            user: req.userId
        }).select("products");

        const productIds = (wishlist?.products || [])
            .map(entry => {
                // Supports both old and new wishlist structures
                const productId = entry?.product || entry;

                return productId?.toString();
            })
            .filter(Boolean);

        return res.json({
            success: true,
            productIds
        });

    } catch (error) {
        console.error("Get wishlist IDs error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load wishlist status."
        });
    }
};




// ADD PRODUCT TO WISHLIST
export const addToWishlist = async (req, res) => {
    const wantsJson = req.get("Accept")?.includes("application/json");

    try {
        const { productId } = req.params;

        // Validate product ID
        if (!mongoose.isValidObjectId(productId)) {
            if (wantsJson) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid product."
                });
            }

            setMessage(res, "error", "Invalid product.");
            return res.redirect("/products");
        }

        // Check whether product exists and is available
        const product = await Product.findOne({
            _id: productId,
            isDeleted: { $ne: true }
        });

        if (!product) {
            if (wantsJson) {
                return res.status(404).json({
                    success: false,
                    message: "This product is unavailable."
                });
            }

            setMessage(res, "error", "This product is unavailable.");
            return res.redirect("/products");
        }
        //Wishlist max


        // Remove an existing entry for this product
        await Wishlist.findOneAndUpdate(
            { user: req.userId },
            {
                $pull: {
                    products: { product: product._id }
                }
            },
            {
                upsert: true,
                setDefaultsOnInsert: true
            }
        );

        // Add the product without requiring a case diameter
        await Wishlist.updateOne(
            { user: req.userId },
            {
                $push: {
                    products: {
                        product: product._id
                    }
                }
            }
        );

        if (wantsJson) {
            return res.json({
                success: true,
                action: "added",
                productId,
                message: "Added to your wishlist."
            });
        }

        setMessage(res, "success", "Watch added to your wishlist.");
        return res.redirect("/wishlist");

    } catch (error) {
        console.error("Add to wishlist error:", error);

        if (wantsJson) {
            return res.status(500).json({
                success: false,
                message: "Unable to add this watch to your wishlist."
            });
        }

        setMessage(res, "error", "Unable to add this watch to your wishlist.");
        return res.redirect("/products");
    }
};




// REMOVE PRODUCT FROM WISHLIST
export const removeFromWishlist = async (req, res) => {
    const wantsJson = req.get("Accept")?.includes("application/json");

    try {
        const { productId } = req.params;

        if (!mongoose.isValidObjectId(productId)) {
            if (wantsJson) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid product."
                });
            }

            setMessage(res, "error", "Invalid product.");
            return res.redirect("/wishlist");
        }

        await Wishlist.updateOne(
            { user: req.userId },
            {
                $pull: {
                    products: {
                        product: new mongoose.Types.ObjectId(productId)
                    }
                }
            }
        );

        if (wantsJson) {
            return res.json({
                success: true,
                action: "removed",
                productId,
                message: "Removed from your wishlist."
            });
        }

        setMessage(res, "success", "Watch removed from your wishlist.");
        return res.redirect("/wishlist");

    } catch (error) {
        console.error("Remove from wishlist error:", error);

        if (wantsJson) {
            return res.status(500).json({
                success: false,
                message: "Unable to remove this watch."
            });
        }

        setMessage(res, "error", "Unable to remove this watch.");
        return res.redirect("/wishlist");
    }
};