import Product from "../../models/productModel.js";
import { setMessage } from "../../utils/message.js";
import cloudinary from "../../config/cloudinary.js";
import Category from "../../models/categoryModel.js";




//Case diameter
const parseCaseDiameters = (rawValue) => {
    const rawValues = Array.isArray(rawValue)
        ? rawValue
        : String(rawValue ?? "").split(",");

    const values = rawValues
        .map(value => String(value).trim())
        .filter(Boolean);

    const diameters = values.map(Number);

    const isValid =
        diameters.length > 0 &&
        diameters.every(
            value =>
                Number.isFinite(value) &&
                value >= 1 &&
                value <= 100
        ) &&
        new Set(diameters).size === diameters.length;

    if (!isValid) {
        throw new Error(
            "Select at least one valid, unique case diameter."
        );
    }

    return diameters.sort((a, b) => a - b);
};




const parseProductPricing = (price, orginalPrice) => {
    const sellingPrice = Number(price);

    if (
        price === undefined ||
        String(price).trim() === "" ||
        !Number.isFinite(sellingPrice) ||
        sellingPrice <= 0
    ) {
        throw new Error(
            "Selling price must be greater than zero."
        );
    }

    const originalPriceInput =
        String(orginalPrice ?? "").trim();

    // No offer price difference: regular selling price
    if (originalPriceInput === "") {
        return {
            price: sellingPrice,
            orginalPrice: null,
            discountPercentage: 0
        };
    }

    const originalPrice = Number(originalPriceInput);

    if (
        !Number.isFinite(originalPrice) ||
        originalPrice <= sellingPrice
    ) {
        throw new Error(
            "Original price must be greater than the selling price."
        );
    }

    const discountPercentage = Math.round(
        ((originalPrice - sellingPrice) / originalPrice) * 100
    );

    return {
        price: sellingPrice,
        orginalPrice: originalPrice,
        discountPercentage
    };
};




// Product management page
export const getProducts = async (req, res) => {
    try {

        const search = req.query.search?.trim() || "";
        const category = req.query.category?.trim() || "";

        const page = Math.max(
            parseInt(req.query.page, 10) || 1,
            1
        );

        const limit = 5;
        const skip = (page - 1) * limit;

        const filter = {}


        //Search
        if (search) {
            filter.$or = [
                {
                    productName: {
                        $regex: search,
                        $options: "i"
                    }
                },
                {
                    brand: {
                        $regex: search,
                        $options: "i"
                    }
                },
                {
                    category: {
                        $regex: search,
                        $options: "i"
                    }
                }
            ];
        }


        //Category filter

        if (category) {
            filter.category = {
                $regex: `^${category.replace(
                    /[.*+?^${}()|[\]\\]/g,
                    "\\$&"
                )}$`,
                $options: "i"
            };
        }

        //Count matching products
        const totalProducts = await Product.countDocuments(filter)
        const totalPages = Math.ceil(totalProducts/limit)

        


        //Page validation

        if (totalPages > 0 && page > totalPages) {

            const params = new URLSearchParams();

            if (search) {
                params.set("search", search);
            }

            if (category) {
                params.set("category", category);
            }

            params.set("page", totalPages);

            return res.redirect(
                `/admin/products?${params.toString()}`
            );
        }


        //Fetch products

        const products = await Product
            .find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit);


            //Categories

        const categories = await Product.distinct("category")


        //Render

        res.render("admin/products", {
            products,
            search,
            category,
            categories: categories.filter(Boolean).sort(),
            currentPage: page,
            totalPages,
            totalProducts
        });

    } catch (error) {

        console.log(
            "Error fetching products: ",
            error
        );

        setMessage(
            res,
            "error",
            "Unable to load products"
        );

        return res.redirect(
            "/admin/dashboard"
        );
    }
};





export const getAddProduct = async (req, res) => {
    try {
        // Fetch active categories from Category Management
        const categories = await Category.find({
            isActive: true
        }).sort({ name: 1 });

        // Pass categories to addProduct.ejs
        return res.render("admin/addProduct", {
            categories
        });

    } catch (error) {
        console.error(
            "Error loading add product page:",
            error
        );

        setMessage(
            res,
            "error",
            "Unable to load add product page"
        );

        return res.redirect("/admin/products");
    }
};









export const addProduct = async (req, res) => {
    try {
        const {
            productName,
            description,
            category,
            gender,
            brand,
            price,
            orginalPrice,
            size,
            caseDiameters,
            waterResistance,
            warrantyPeriod
        } = req.body;


        //Image count
        const uploadedFiles = req.files || []

        if(uploadedFiles.length < 3){
            setMessage(res, "error", "Please upload at least 3 images.")

            return res.redirect("/admin/products/add")
        }

        if(uploadedFiles.length > 13){
            setMessage(res, "error", "You can upload a maximum of 13 product images.")

            return res.redirect("/admin/products/add")
        }


        // 1. Validate selected case diameters
        const parsedCaseDiameters =
            parseCaseDiameters(caseDiameters);

        // 2. Validate selling price and original price
        const pricing = parseProductPricing(
            price,
            orginalPrice
        );

        // 3. Read stock for each selected diameter
        const submittedVariantStock = req.body.variantStock || {};

        const variants = parsedCaseDiameters.map((diameter) => {
            const key = String(diameter);

            // Support both nested and bracket-style field names
            const rawQuantity =
                submittedVariantStock[key] ??
                req.body[`variantStock[${key}]`];

            if (
                rawQuantity === undefined ||
                String(rawQuantity).trim() === ""
            ) {
                throw new Error(
                    `Please enter the stock quantity for ${diameter} mm.`
                );
            }

            const quantity = Number(rawQuantity);

            if (
                !Number.isSafeInteger(quantity) ||
                quantity < 0
            ) {
                throw new Error(
                    `Stock for ${diameter} mm must be a whole number greater than or equal to zero.`
                );
            }

            return {
                caseDiameter: diameter,
                stock: quantity
            };
        });

        // 4. Calculate total stock across all diameters
        const totalStock = variants.reduce(
            (total, variant) => total + variant.stock,
            0
        );

        if (!Number.isSafeInteger(totalStock)) {
            throw new Error("The total stock quantity is too large.");
        }

        // 5. Upload product images to Cloudinary
        const imageUrls = [];

        if (req.files && req.files.length > 0) {
            for (const file of req.files) {
                if (!file.buffer) {
                    throw new Error(
                        "Image upload configuration must provide file buffers. Please check your Multer storage settings."
                    );
                }

                const result = await new Promise((resolve, reject) => {
                    const uploadStream =
                        cloudinary.uploader.upload_stream(
                            {
                                folder: "zeitelle/products",
                                resource_type: "image",
                                transformation: [
                                    {
                                        width: 1200,
                                        height: 1200,
                                        crop: "fill",
                                        gravity: "center"
                                    }
                                ]
                            },
                            (error, uploadedImage) => {
                                if (error) {
                                    return reject(error);
                                }

                                resolve(uploadedImage);
                            }
                        );

                    uploadStream.end(file.buffer);
                });

                imageUrls.push(result.secure_url);
            }
        }

        // 6. Create the product using the validated values
        const product = new Product({
            productName: productName?.trim(),
            description,
            category,
            gender,
            brand,

            price: pricing.price,
            orginalPrice: pricing.orginalPrice,
            discountPercentage: pricing.discountPercentage,

            caseDiameters: parsedCaseDiameters,
            variants,
            stock: totalStock,

            size: size ||
                parsedCaseDiameters
                    .map((diameter) => `${diameter}mm`)
                    .join(", "),

            waterResistance,
            warrantyPeriod,

            // Your model uses "image", singular
            image: imageUrls,

            isDeleted: false
        });

        await product.save();

        setMessage(
            res,
            "success",
            "Product added successfully"
        );

        return res.redirect("/admin/products");

    } catch (error) {
        console.error("Error adding product:", error);

        setMessage(
            res,
            "error",
            error.message || "Unable to add product"
        );

        return res.redirect("/admin/products/add");
    }
};





export const getEditProduct = async (req, res) => {
    try {
        const product = await Product.findById(req.params.id);

        if (!product || product.isDeleted) {
            return res.redirect("/admin/products");
        }

        const categories = await Category.find({
            isActive: true
        }).sort({ name: 1 });

        return res.render("admin/editProduct", {
            product,
            categories,
            formData: {},
            fieldErrors: {}
        });

    } catch (error) {
        console.error("Get edit product error:", error);
        return res.redirect("/admin/products");
    }
};




//Edit Products


export const editProduct = async (req, res) => {
    try {
        const { id } = req.params;

        const {
            productName,
            description,
            category,
            gender,
            brand,
            price,
            orginalPrice,
            size,
            caseDiameters,
            waterResistance,
            warrantyPeriod
        } = req.body;

        // 1. Find the existing product
        const product = await Product.findOne({
            _id: id,
            isDeleted: false
        });

        if (!product) {
            setMessage(res, "error", "Product not found");
            return res.redirect("/admin/products");
        }


        // 2. Process existing images marked for removal
        const existingImages = Array.isArray(product.image)
            ? [...product.image]
            : [];

        const newlyUploadedFiles = req.files || [];

        let removedIndexes = [];

        try {
            const rawIndexes = req.body.removedImageIndexes || "[]";

            removedIndexes = JSON.parse(rawIndexes);

            if (!Array.isArray(removedIndexes)) {
                throw new Error("Invalid image removal data.");
            }

            removedIndexes = removedIndexes.map(index => {
                const parsedIndex = Number(index);

                if (
                    !Number.isInteger(parsedIndex) ||
                    parsedIndex < 0 ||
                    parsedIndex >= existingImages.length
                ) {
                    throw new Error("Invalid image removal index.");
                }

                return parsedIndex;
            });

            // Remove duplicate indexes
            removedIndexes = [...new Set(removedIndexes)];

        } catch (error) {
            throw new Error(
                "Invalid image removal request. Please refresh the page and try again."
            );
        }

        // Keep only images that were not marked for removal
        const remainingImages = existingImages.filter(
            (image, index) => !removedIndexes.includes(index)
        );

        // Validate the final count after removals and new uploads
        const totalImageCount =
            remainingImages.length + newlyUploadedFiles.length;

        if (totalImageCount < 3) {
            throw new Error(
                "A product must have at least 3 images. Please keep or upload more images."
            );
        }

        if (totalImageCount > 13) {
            throw new Error(
                "A product can have a maximum of 13 images."
            );
        }



        // 3. Validate selling price and original price
        const pricing = parseProductPricing(
            price,
            orginalPrice
        );

        // 4. Validate and preserve case diameters
        let parsedCaseDiameters;

        if (
            caseDiameters !== undefined &&
            String(
                Array.isArray(caseDiameters)
                    ? caseDiameters.join(",")
                    : caseDiameters
            ).trim() !== ""
        ) {
            parsedCaseDiameters =
                parseCaseDiameters(caseDiameters);
        } else if (
            Array.isArray(product.caseDiameters) &&
            product.caseDiameters.length > 0
        ) {
            parsedCaseDiameters = [
                ...product.caseDiameters
            ].map(Number);
        } else if (
            Number.isFinite(Number(product.caseDiameter)) &&
            Number(product.caseDiameter) >= 1 &&
            Number(product.caseDiameter) <= 100
        ) {
            // Support older products
            parsedCaseDiameters = [
                Number(product.caseDiameter)
            ];
        } else {
            throw new Error(
                "Please select at least one case diameter."
            );
        }

        // Ensure diameters are valid and unique
        parsedCaseDiameters =
            parseCaseDiameters(parsedCaseDiameters);

        // 5. Validate stock for each selected diameter
        const submittedVariantStock =
            req.body.variantStock || {};

        const updatedVariants = parsedCaseDiameters.map(
            (diameter) => {
                const key = String(diameter);

                const rawQuantity =
                    submittedVariantStock[key] ??
                    req.body[`variantStock[${key}]`];

                if (
                    rawQuantity === undefined ||
                    rawQuantity === null ||
                    String(rawQuantity).trim() === ""
                ) {
                    throw new Error(
                        `Please enter the stock quantity for ${diameter} mm.`
                    );
                }

                const quantity = Number(rawQuantity);

                if (
                    !Number.isSafeInteger(quantity) ||
                    quantity < 0
                ) {
                    throw new Error(
                        `Stock for ${diameter} mm must be a whole number greater than or equal to zero.`
                    );
                }

                return {
                    caseDiameter: diameter,
                    stock: quantity
                };
            }
        );

        // 6. Calculate total stock
        const totalStock = updatedVariants.reduce(
            (total, variant) => total + variant.stock,
            0
        );

        if (!Number.isSafeInteger(totalStock)) {
            throw new Error(
                "The total stock quantity is too large."
            );
        }

        // 7. Upload new images to Cloudinary
        const newImageUrls = [];

        for (const file of newlyUploadedFiles) {
            if (!file.buffer) {
                throw new Error(
                    "Image file data is missing. Please check your Multer storage configuration."
                );
            }

            const uploadedImage = await new Promise(
                (resolve, reject) => {
                    const uploadStream =
                        cloudinary.uploader.upload_stream(
                            {
                                folder: "zeitelle/products",
                                resource_type: "image",
                                timeout: 120000,
                                transformation: [
                                    {
                                        width: 1200,
                                        height: 1200,
                                        crop: "fill",
                                        gravity: "center"
                                    }
                                ]
                            },
                            (error, result) => {
                                if (error) {
                                    return reject(error);
                                }

                                resolve(result);
                            }
                        );

                    uploadStream.end(file.buffer);
                }
            );

            if (!uploadedImage?.secure_url) {
                throw new Error(
                    "Unable to upload a product image. Please try again."
                );
            }

            newImageUrls.push(uploadedImage.secure_url);
        }

        // 8. Update product information
        product.productName = productName?.trim();
        product.description = description;
        product.category = category;
        product.gender = gender;
        product.brand = brand;

        // Pricing
        product.price = pricing.price;
        product.orginalPrice = pricing.orginalPrice;
        product.discountPercentage =
            pricing.discountPercentage;

        // Case diameters and inventory
        product.caseDiameters = parsedCaseDiameters;
        product.variants = updatedVariants;
        product.stock = totalStock;

        product.size = size ||
            parsedCaseDiameters
                .map((diameter) => `${diameter}mm`)
                .join(", ");

        // Other product details
        product.waterResistance = waterResistance;
        product.warrantyPeriod = warrantyPeriod;


        // 9. Save only retained existing images and new uploads
        product.image = [
            ...remainingImages,
            ...newImageUrls
        ];

        // 10. Save the updated product
        await product.save();

        setMessage(
            res,
            "success",
            "Product updated successfully"
        );

        return res.redirect("/admin/products");

    } catch (error) {
        console.error("ERROR UPDATING PRODUCT:", error);

        const fieldErrors = {};

        const errorMessage = error.message || "Unable to update product";

        // Identify the relevant field
        if (errorMessage.includes("Selling price")) {
            fieldErrors.price = errorMessage;

        } else if (errorMessage.includes("Original price")) {
            fieldErrors.orginalPrice = errorMessage;

        } else if (errorMessage.includes("case diameter")) {
            fieldErrors.size = errorMessage;

        } else if (errorMessage.includes("stock")) {
            fieldErrors.stock = errorMessage;

        } else if (errorMessage.includes("image")) {
            fieldErrors.images = errorMessage;

        } else {
            fieldErrors.general = errorMessage;
        }

        // Handle Mongoose validation errors
        if (error.errors) {
            Object.keys(error.errors).forEach(key => {
                fieldErrors[key] = error.errors[key].message;
            });
        }

        try {
            const product = await Product.findById(req.params.id);

            if (!product) {
                return res.redirect("/admin/products");
            }

            const categories = await Category.find({
                isActive: true
            }).sort({ name: 1 });

            return res.status(400).render("admin/editProduct", {
                product,
                categories,
                formData: req.body,
                fieldErrors
            });

        } catch (renderError) {
            console.error("Error rendering edit product:", renderError);

            setMessage(res, "error", "Unable to process product update.");

            return res.redirect(
                `/admin/products/edit/${req.params.id}`
            );
        }
    }
}






//Delete product
export const deleteProduct = async(req,res)=>{
    try{

        const product = await Product.findById(req.params.id)

        if(!product){
            setMessage(res, "error", "Product not found")
            return res.redirect("/admin/products")
        }

        await Product.findByIdAndDelete(req.params.id)

        setMessage(res, "success", "Product permanently deleted")
        return res.redirect("/admin/products")

    }catch(error){

        console.log("Error permanently deleting product:", error)
        setMessage(res, "error", "Unable to delete product")
        return res.redirect("/admin/products")

    }
}


//Soft delete
export const toggleProductStatus = async(req,res)=>{

    try{

        const product = await Product.findById(req.params.id)

        if(!product){
            setMessage(res, "error", "Product not found")
            return res.redirect("/admin/products")
        }

        product.isDeleted = !product.isDeleted

        await product.save()

        setMessage(res, "success", product.isDeleted? "Product unlisted successfully" : "Product listed successfully")

        return res.redirect("/admin/products")

    }catch(error){

        console.error("Toggle product status error", error)

        setMessage(res, "error", "Unable to update product status.")

        return res.redirect("/admin/products")

    }

}




