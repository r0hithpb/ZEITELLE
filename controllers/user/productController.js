import Product from "../../models/productModel.js";
import Category from "../../models/categoryModel.js";
import { getBestOffersForProducts } from "../../services/offerService.js";
import { calculateItemOfferPrice } from "../../utils/offerPricing.js";


//Product listing page
export const getProducts = async(req,res)=>{
    try{
        //Get query params
        const search = req.query.search?.trim() || ""
        const sortOption = req.query.sort || "relevance"
        const category = req.query.category?.trim() || ""
        const brand = req.query.brand?.trim() || ""
        const caseDiameter = req.query.caseDiameter?.trim() || ""


        const minPrice = req.query.minPrice? Number(req.query.minPrice) : null

        const maxPrice = req.query.maxPrice? Number(req.query.maxPrice) : null 

        //Build filter query
        const filterQuery = {
            isDeleted: false 
        }

        // Get active categories
const categories = await Category.find({
    isActive: true
})
.sort({ name: 1 })
.select("name")
.lean();

// Get active category names
const activeCategoryNames = categories.map(
    categoryItem => categoryItem.name
);

// Filter products to show only active categories
filterQuery.category = {
    $in: activeCategoryNames.map(
        name => new RegExp(
            `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
            "i"
        )
    )
};

// Selected category filter
if (category) {

    const selectedCategory = categories.find(
        categoryItem =>
            categoryItem.name.toLowerCase() === category.toLowerCase()
    );

    if (selectedCategory) {

        filterQuery.category = {
            $regex: `^${selectedCategory.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
            $options: "i"
        };

    } else {

        // Inactive or unavailable category
        filterQuery.category = {
            $in: []
        };

    }
}
        


// ========================================
// PRODUCT SEARCH
// ========================================

if (search) {

    // Split the search into individual words
    const searchTerms = search
        .split(/\s+/)
        .filter(Boolean);

    // Escape special regular-expression characters
    const escapedTerms = searchTerms.map(term =>
        term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    );

    // Every word must match at least one searchable field
    filterQuery.$and = escapedTerms.map(term => ({

        $or: [
            {
                productName: {
                    $regex: term,
                    $options: "i"
                }
            },
            {
                brand: {
                    $regex: term,
                    $options: "i"
                }
            },
            {
                category: {
                    $regex: term,
                    $options: "i"
                }
            }
        ]

    }));
}




        //Brand filter
        if(brand){
            filterQuery.brand = {
                $regex: `^${brand}$`,
                $options: "i"
            }
        }

        //Case diameter filter
        if(caseDiameter){
            filterQuery.caseDiameters = Number(caseDiameter)
        }


        //Price filter
        if(
            (minPrice !== null && !isNaN(minPrice)) ||
            (maxPrice !== null && !isNaN(maxPrice))
        ){
            filterQuery.price = {}

            if(minPrice !== null && !isNaN(minPrice)){
                filterQuery.price.$gte = minPrice
            }

            if(maxPrice !== null && !isNaN(maxPrice)){
                filterQuery.price.$lte = maxPrice
            }
            
        }


            // Sort
            let sortQuery = {
                createdAt: -1
            };

            // Relevance (default)
            if (sortOption === "relevance") {
                sortQuery = {
                    createdAt: -1
                };
            }

            else if (sortOption === "priceLow") {
                sortQuery = {
                    price: 1
                };
            }

            else if (sortOption === "priceHigh") {
                sortQuery = {
                    price: -1
                };
            }

            else if (sortOption === "nameAZ") {
                sortQuery = {
                    productName: 1
                };
            }

            else if (sortOption === "nameZA") {
                sortQuery = {
                    productName: -1
                };
            }


        //Get products count
        const totalProducts = await Product.countDocuments(filterQuery)

        const products = await Product
            .find(filterQuery)
            .sort(sortQuery)
            .lean();

        // Best active offer for each product (larger of product / category offer)
        const offerMap = await getBestOffersForProducts(products);

        // Calculate offer prices without modifying database prices
        const productsWithOffers = products.map(product => {
            const offer = offerMap.get(product._id.toString()) || null;

            const offerPricing = calculateItemOfferPrice(
                product.price,
                1,
                offer
            );

            return {
                ...product,
                offer: offerPricing.appliedOffer,
                originalPriceBeforeOffer: offerPricing.originalUnitPrice,
                offerDiscount: offerPricing.discountPerUnit,
                finalPrice: offerPricing.finalUnitPrice
            };
        });


        //Brand options

        const brands = await Product.distinct(
            "brand",
            {
                isDeleted: false,
                category: {
                    $in: activeCategoryNames.map(
                        name => new RegExp(
                            `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
                            "i"
                        )
                    )
                }
            }
        );

        

        //Price range
        const priceData = await Product.aggregate([
            {
                $match: {
                    isDeleted: false,
                    category: {
                        $in: activeCategoryNames.map(
                            name => new RegExp(
                                `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
                                "i"
                            )
                        )
                    }
                }
            },
            {
                $group: {
                    _id: null,
                    minPrice: {
                        $min: "$price"
                    },
                    maxPrice: {
                        $max: "$price"
                    }
                }
            }
        ]);


        const availableMinPrice = priceData.length > 0 ? priceData[0].minPrice: 0

        const availableMaxPrice = priceData.length > 0? priceData[0].maxPrice: 0


        //Render
        res.render("user/products", {
            products: productsWithOffers,
            totalProducts,
            search,
            sortOption,
            category,
            brand,
            caseDiameter,
            minPrice,
            maxPrice,
            categories,
            brands,
            availableMinPrice,
            availableMaxPrice
        })


    }catch(error){

        console.error("Get products error: ",error)
        return res.status(500).send("Something went wrong while loading products.")

    }
}


//Product details page


export const getProductDetails = async (req, res) => {
    try {
        const { id } = req.params;
        const product = await Product.findOne({
            _id: id,
            isDeleted: false
        });

        // Check whether the product's category is active
        if (product) {
            const activeCategory = await Category.findOne({
                name: {
                    $regex: `^${product.category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
                    $options: "i"
                },
                isActive: true
            });

            if (!activeCategory) {
                return res.redirect("/products");
            }
        }

        // Redirect if the product does not exist or is unavailable.
        if (!product) {
            return res.redirect("/products");
        }

// Get active categories
const activeCategories = await Category.find({
    isActive: true
})
.select("name")
.lean();

// Create case-insensitive category filters
const activeCategoryRegex = activeCategories.map(
    categoryItem =>
        new RegExp(
            `^${categoryItem.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
            "i"
        )
);

        // Get related products only from active categories
        const relatedProducts = await Product.find({
            _id: { $ne: product._id },
            isDeleted: false,

            category: {
                $in: activeCategoryRegex
            },

            $or: [
                ...(product.category
                    ? [{ category: product.category }]
                    : []),

                ...(product.brand
                    ? [{ brand: product.brand }]
                    : [])
            ]
        })
        .sort({ createdAt: -1 })
        .limit(4)
        .select(
            "productName brand category price image stock caseDiameters"
        )
        .lean();

        // Best active offer for the main product and related products
        // (larger of product / category offer)
        const offerMap = await getBestOffersForProducts([
            product,
            ...relatedProducts
        ]);

        // Calculate main product offer price
        const mainProductOffer = offerMap.get(product._id.toString()) || null;

        const mainProductPricing = calculateItemOfferPrice(
            product.price,
            1,
            mainProductOffer
        );

        const productWithOffer = {
            ...product.toObject(),
            offer: mainProductPricing.appliedOffer,
            originalPriceBeforeOffer: mainProductPricing.originalUnitPrice,
            offerDiscount: mainProductPricing.discountPerUnit,
            finalPrice: mainProductPricing.finalUnitPrice
        };

        // Calculate related product offer prices
        const relatedProductsWithOffers = relatedProducts.map(item => {
            const offer = offerMap.get(item._id.toString()) || null;

            const pricing = calculateItemOfferPrice(
                item.price,
                1,
                offer
            );

            return {
                ...item,
                offer: pricing.appliedOffer,
                originalPriceBeforeOffer: pricing.originalUnitPrice,
                offerDiscount: pricing.discountPerUnit,
                finalPrice: pricing.finalUnitPrice
            };
        });

        return res.render("user/productDetails", {
            product: productWithOffer,
            relatedProducts: relatedProductsWithOffers
        });

    } catch (error) {
        console.error("Get product details error:", error);

        // Invalid MongoDB product IDs should also return customers
        // to the collection page.
        if (error.name === "CastError") {
            return res.redirect("/products");
        }

        return res.status(500).send(
            "Something went wrong while loading product details."
        );
    }
};