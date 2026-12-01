
import Product from "../../models/productModel.js";
import Cart from "../../models/cartModel.js";
import { getBestOffersForProducts } from "../../services/offerService.js";
import { calculateItemOfferPrice } from "../../utils/offerPricing.js";

// Home page
export const getHomePage = async (req, res) => {
    try {

        // Get latest 4 products
        const newArrivals = await Product.find({
            isDeleted: false
        })
            .sort({ createdAt: -1 })
            .limit(4);


        // =========================================
        // GET FEATURED PRODUCT FOR ZENITH SECTION
        // =========================================

        const featuredProduct = await Product.findOne({
            isDeleted: false,
            stock: { $gt: 0 },
            "image.0": { $exists: true }
        }).sort({ price: -1, createdAt: -1 });


        // =========================================
        // CALCULATE OFFERS FOR NEW ARRIVALS
        // =========================================

        const offerMap = await getBestOffersForProducts(newArrivals);

        const newArrivalsWithOffers = newArrivals.map(product => {

            const pricing = calculateItemOfferPrice(
                product.price,
                1,
                offerMap.get(product._id.toString()) || null
            );

            return {
                ...product.toObject(),
                offer: pricing.appliedOffer,
                originalPriceBeforeOffer: pricing.originalUnitPrice,
                finalPrice: pricing.finalUnitPrice
            };

        });


        // =========================================
        // CALCULATE FEATURED PRODUCT OFFER
        // =========================================

        let featuredProductWithOffer = null;

        if (featuredProduct) {

            const featuredOfferMap = await getBestOffersForProducts([
                featuredProduct
            ]);

            const featuredPricing = calculateItemOfferPrice(
                featuredProduct.price,
                1,
                featuredOfferMap.get(featuredProduct._id.toString()) || null
            );

            featuredProductWithOffer = {
                ...featuredProduct.toObject(),
                offer: featuredPricing.appliedOffer,
                originalPriceBeforeOffer: featuredPricing.originalUnitPrice,
                finalPrice: featuredPricing.finalUnitPrice
            };

        }


        // =========================================
        // CALCULATE CART ITEM COUNT
        // =========================================

        let cartCount = 0;

        if (req.userId) {

            const cart = await Cart.findOne({
                user: req.userId
            }).populate("items.product");

            if (cart && Array.isArray(cart.items)) {

                cartCount = cart.items.reduce((total, item) => {

                    const product = item.product;

                    if (
                        product &&
                        product.isDeleted === false
                    ) {
                        return total + Number(item.quantity || 0);
                    }

                    return total;

                }, 0);

            }

        }


        // =========================================
        // RENDER HOME PAGE
        // =========================================

        res.render("user/home", {

            newArrivals: newArrivalsWithOffers,

            featuredProduct: featuredProductWithOffer,

            cartCount

        });

    } catch (error) {

        console.error("Get home page error:", error);

        return res.status(500).send(
            "Something went wrong while loading home page"
        );

    }
};
