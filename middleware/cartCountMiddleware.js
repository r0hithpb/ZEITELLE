import jwt from "jsonwebtoken";
import Cart from "../models/cartModel.js";

export const cartCountMiddleware = async (req, res, next) => {
    res.locals.cartCount = 0;

    try {
        const token = req.cookies?.token;

        if (!token || !process.env.JWT_SECRET) {
            return next();
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const cart = await Cart.findOne({
            user: decoded.userId
        }).populate("items.product", "isDeleted");

        if (cart && Array.isArray(cart.items)) {
            // Counts products only (quantity is ignored)
            res.locals.cartCount = cart.items.filter(item =>
                item.product &&
                item.product.isDeleted !== true
            ).length;
        }

    } catch (error) {
        res.locals.cartCount = 0;
    }

    next();
};
