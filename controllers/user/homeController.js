import Product from "../../models/productModel.js";
import Cart from "../../models/cartModel.js";

// Home page
export const getHomePage = async (req, res) => {
    try {
        // Get latest 4 products
        const newArrivals = await Product.find({
            isDeleted: false
        })
            .sort({ createdAt: -1 })
            .limit(4);

        // Calculate cart item count
        let cartCount = 0;

        if (req.userId) {
            const cart = await Cart.findOne({
                user: req.userId
            }).populate("items.product")



            if (cart && Array.isArray(cart.items)) {
                cartCount = cart.items.reduce((total, item)=>{
                    const product = item.product

                    if(
                        product && 
                        product.isDeleted === false 
                    ){
                        return total + Number(item.quantity || 0)
                    }
                    return total

                }, 0)
            }

        }

        // Render home page with cart count
        res.render("user/home", {
            newArrivals,
            cartCount
        });

    } catch (error) {
        console.error("Get home page error:", error);

        return res.status(500).send(
            "Something went wrong while loading home page"
        );
    }
};
