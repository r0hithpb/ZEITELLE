import Category from "../../models/categoryModel.js";
import Product from "../../models/productModel.js";
import { setMessage, getFlash, setFormData, takeFormData } from "../../utils/message.js";

// Messages travel in a one-time cookie, never in the URL
const redirectWithMessage = (res, type, message, path = "/admin/categories") => {
    setMessage(res, type, message);
    return res.redirect(path);
};

const DEFAULT_CATEGORIES = [
    "Quartz",
    "Mechanical",
    "Automatic",
    "Solar",
    "Spring Drive"
];

// Escape special characters before using category names in regex.
const escapeRegex = (value) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Keep category names consistent with existing product category strings.
const normalizeName = (value) =>
    String(value || "").trim().replace(/\s+/g, " ");

// Letters/numbers first, then letters, numbers, space, & ' . -
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} &'.\-]*$/u;

// Seed standard categories and discover existing product categories.
async function syncExistingCategories() {
    const productCategories = await Product.distinct("category", {
        isDeleted: { $ne: true },
        category: { $exists: true, $ne: "" }
    });

    const allNames = [
        ...DEFAULT_CATEGORIES,
        ...productCategories
    ];

    for (const rawName of allNames) {
        const name = normalizeName(rawName);

        if (!name) continue;

        await Category.updateOne(
            { normalizedName: name.toLowerCase() },
            {
                $setOnInsert: {
                    name,
                    normalizedName: name.toLowerCase(),
                    description: "",
                    isActive: true
                }
            },
            { upsert: true }
        );
    }
}

// Count products without counting soft-deleted products.
async function getProductCount(categoryName) {
    const escapedName = escapeRegex(categoryName);

    return Product.countDocuments({
        isDeleted: { $ne: true },
        category: {
            $regex: `^${escapedName}$`,
            $options: "i"
        }
    });
}

// GET /admin/categories
export const getCategories = async (req, res) => {
    try {
        await syncExistingCategories();

        const categories = await Category.find().sort({
            name: 1
        }).lean();

        const categoriesWithCounts = await Promise.all(
            categories.map(async (category) => ({
                ...category,
                productCount: await getProductCount(category.name)
            }))
        );

        const totalCategories = categories.length;
        const activeCategories = categories.filter(
            (category) => category.isActive
        ).length;
        const inactiveCategories = totalCategories - activeCategories;




        const flash = getFlash(res);
        const savedForm = takeFormData(req, res);

        res.render("admin/categories", {
            categories: categoriesWithCounts,
            totalCategories,
            activeCategories,
            inactiveCategories,
            message: flash.message,
            messageType: flash.messageType,

            // Preserve form values after validation errors
            formData: {
                name: savedForm.name || "",
                description: savedForm.description || ""
            }
        });




    } catch (error) {
        console.error("Get categories error:", error);

        res.status(500).send(
            "Unable to load categories. Please try again."
        );
    }
};

// POST /admin/categories/add
export const addCategory = async (req, res) => {
    try {
        const name = normalizeName(req.body.name);
        const description = String(
            req.body.description || ""
        ).trim();

        const redirectWithError = (message) => {
            setFormData(res, { name, description });

            return redirectWithMessage(res, "error", message);
        };

        if (!name) {
            return redirectWithError("Category name is required.");
        }

        if (name.length < 2) {
            return redirectWithError("Category name must be at least 2 characters.");
        }

        if (name.length > 60) {
            return redirectWithError("Category name cannot exceed 60 characters.");
        }

        if (!/\p{L}/u.test(name)) {
            return redirectWithError("Category name must contain at least one letter.");
        }

        if (!NAME_PATTERN.test(name)) {
            return redirectWithError("Only letters, numbers, spaces and & ' . - are allowed.");
        }

        if (description.length > 300) {
            return redirectWithError("Description cannot exceed 300 characters.");
        }

        const normalizedName = name.toLowerCase();

        const existingCategory = await Category.findOne({
            normalizedName
        });

        if (existingCategory) {
            return redirectWithError("This category already exists.");
        }

        await Category.create({
            name,
            normalizedName,
            description,
            isActive: true
        });

        return redirectWithMessage(res, "success", "Category added successfully.");
    } catch (error) {
        console.error("Add category error:", error);

        const message = error.code === 11000
            ? "This category already exists."
            : "Unable to add category.";

        return redirectWithMessage(res, "error", message);
    }
};

// POST /admin/categories/edit/:id
export const editCategory = async (req, res) => {
    try {
        const { id } = req.params;
        const name = normalizeName(req.body.name);
        const description = String(
            req.body.description || ""
        ).trim();

        if (!name || name.length > 60 || description.length > 300) {
            return redirectWithMessage(res, "error", "Please enter valid category details.");
        }

        const category = await Category.findById(id);

        if (!category) {
            return redirectWithMessage(res, "error", "Category not found.");
        }

        const normalizedName = name.toLowerCase();

        const duplicate = await Category.findOne({
            normalizedName,
            _id: { $ne: category._id }
        });

        if (duplicate) {
            return redirectWithMessage(res, "error", "Another category already uses this name.");
        }

        // Existing product category strings must be renamed too.
        const oldName = category.name;
        const oldPattern = `^${escapeRegex(oldName)}$`;

        await Product.updateMany(
            {
                category: {
                    $regex: oldPattern,
                    $options: "i"
                }
            },
            {
                $set: { category: name }
            }
        );

        category.name = name;
        category.normalizedName = normalizedName;
        category.description = description;

        await category.save();

        return redirectWithMessage(res, "success", "Category updated successfully.");
    } catch (error) {
        console.error("Edit category error:", error);

        const message = error.code === 11000
            ? "Another category already uses this name."
            : "Unable to update category.";

        return redirectWithMessage(res, "error", message);
    }
};

// POST /admin/categories/toggle/:id
export const toggleCategoryStatus = async (req, res) => {
    try {
        const category = await Category.findById(req.params.id);

        if (!category) {
            return redirectWithMessage(res, "error", "Category not found.");
        }

        category.isActive = !category.isActive;
        await category.save();

        const message = category.isActive
            ? "Category activated successfully."
            : "Category deactivated successfully.";

        return redirectWithMessage(res, "success", message);
    } catch (error) {
        console.error("Toggle category error:", error);

        return redirectWithMessage(res, "error", "Unable to change category status.");
    }
};

// POST /admin/categories/delete/:id
export const deleteCategory = async (req, res) => {
    try {
        const category = await Category.findById(req.params.id);

        if (!category) {
            return redirectWithMessage(res, "error", "Category not found.");
        }

        const productCount = await getProductCount(category.name);

        if (productCount > 0) {
            return redirectWithMessage(res, "error", `Cannot delete "${category.name}" because ${productCount} product(s) use it. Reassign those products first or deactivate the category.`);
        }

        await Category.findByIdAndDelete(category._id);

        return redirectWithMessage(res, "success", "Category deleted successfully.");
    } catch (error) {
        console.error("Delete category error:", error);

        return redirectWithMessage(res, "error", "Unable to delete category.");
    }
};