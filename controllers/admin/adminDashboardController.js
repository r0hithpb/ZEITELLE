import Order from "../../models/orderModel.js";
import Product from "../../models/productModel.js";
import { confirmedOrdersFilter } from "../../services/orderVisibilityService.js";

export const getAdminDashboard = (req, res) => {
    res.render("admin/dashboard");
};


/* =========================================
   DASHBOARD SALES CHART
   GET /admin/dashboard/chart?period=daily|weekly|monthly|yearly
========================================= */

const VALID_PERIODS = ["daily", "weekly", "monthly", "yearly"];

const MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

const round2 = (value) =>
    Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const hourLabel = (hour) => {
    if (hour === 0) return "12 AM";
    if (hour < 12) return `${hour} AM`;
    if (hour === 12) return "12 PM";
    return `${hour - 12} PM`;
};

const formatDate = (date) =>
    date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });

// Describes the date range and the chart buckets (bars/points) for a period
const buildBuckets = (period, now) => {
    const year = now.getFullYear();
    const month = now.getMonth();
    const day = now.getDate();

    if (period === "daily") {
        return {
            start: new Date(year, month, day, 0, 0, 0, 0),
            end: new Date(year, month, day, 23, 59, 59, 999),
            labels: Array.from({ length: 24 }, (_, hour) => hourLabel(hour)),
            indexOf: (date) => date.getHours(),
            text: `Hourly sales for today, ${formatDate(now)}`
        };
    }

    if (period === "weekly") {
        const start = new Date(year, month, day - 6, 0, 0, 0, 0);

        const labels = Array.from({ length: 7 }, (_, i) => {
            const date = new Date(year, month, day - 6 + i);

            return `${date.toLocaleDateString("en-IN", { weekday: "short" })} ${date.getDate()}`;
        });

        return {
            start,
            end: new Date(year, month, day, 23, 59, 59, 999),
            labels,
            indexOf: (date) => {
                const dayStart = new Date(
                    date.getFullYear(),
                    date.getMonth(),
                    date.getDate()
                );

                return Math.round((dayStart - start) / 86400000);
            },
            text: `Daily sales, last 7 days (${formatDate(start)} - ${formatDate(now)})`
        };
    }

    if (period === "monthly") {
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        return {
            start: new Date(year, month, 1, 0, 0, 0, 0),
            end: new Date(year, month, daysInMonth, 23, 59, 59, 999),
            labels: Array.from({ length: daysInMonth }, (_, i) => String(i + 1)),
            indexOf: (date) => date.getDate() - 1,
            text: `Daily sales for ${MONTH_NAMES[month]} ${year}`
        };
    }

    // yearly
    return {
        start: new Date(year, 0, 1, 0, 0, 0, 0),
        end: new Date(year, 11, 31, 23, 59, 59, 999),
        labels: [...MONTH_NAMES],
        indexOf: (date) => date.getMonth(),
        text: `Monthly sales for ${year}`
    };
};

export const getDashboardChartData = async (req, res) => {
    try {
        const period = VALID_PERIODS.includes(req.query.period)
            ? req.query.period
            : "monthly";

        const { start, end, labels, indexOf, text } = buildBuckets(
            period,
            new Date()
        );

        // Same rule as the Sales Report: confirmed orders that were not
        // cancelled, failed or refunded in full. Keep the two in sync.
        const orders = await Order.find({
            ...confirmedOrdersFilter,
            orderStatus: { $ne: "CANCELLED" },
            paymentStatus: { $nin: ["FAILED", "REFUNDED"] },
            createdAt: { $gte: start, $lte: end }
        })
            .select("createdAt totalAmount")
            .lean();

        const sales = new Array(labels.length).fill(0);
        const counts = new Array(labels.length).fill(0);

        orders.forEach((order) => {
            const index = indexOf(new Date(order.createdAt));

            if (index >= 0 && index < labels.length) {
                sales[index] += Number(order.totalAmount) || 0;
                counts[index] += 1;
            }
        });

        return res.json({
            period,
            text,
            labels,
            sales: sales.map(round2),
            orders: counts,
            totalSales: round2(sales.reduce((sum, value) => sum + value, 0)),
            totalOrders: orders.length
        });
    } catch (error) {
        console.error("Dashboard chart error:", error);

        return res.status(500).json({
            message: "Unable to load chart data."
        });
    }
};



//    BEST SELLERS (TOP 10)

const SELLER_LIMIT = 10;
const SELLER_TYPES = ["products", "categories", "brands"];
const SELLER_PERIODS = ["all", "yearly", "monthly", "weekly"];

const sellerStartDate = (period) => {
    const now = new Date();

    if (period === "yearly") {
        return new Date(now.getFullYear(), 0, 1);
    }

    if (period === "monthly") {
        return new Date(now.getFullYear(), now.getMonth(), 1);
    }

    if (period === "weekly") {
        return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    }

    return null;
};

const soldItemStages = [
    { $unwind: "$items" },
    {
        $match: {
            "items.status": { $ne: "CANCELLED" },
            "items.returnStatus": { $nin: ["APPROVED", "COMPLETED"] }
        }
    }
];

const unitsAndRevenue = {
    units: { $sum: "$items.quantity" },
    revenue: {
        $sum: { $multiply: ["$items.price", "$items.quantity"] }
    },
    orderIds: { $addToSet: "$_id" }
};

const rankStages = [
    { $sort: { units: -1, revenue: -1, name: 1 } },
    { $limit: SELLER_LIMIT }
];

const productsPipeline = (orderMatch) => [
    { $match: orderMatch },
    ...soldItemStages,
    {
        $group: {
            _id: "$items.product",
            name: { $first: "$items.productName" },
            image: { $first: "$items.image" },
            ...unitsAndRevenue
        }
    },
    ...rankStages,
    {
        $lookup: {
            from: Product.collection.name,
            localField: "_id",
            foreignField: "_id",
            as: "product"
        }
    },
    {
        $project: {
            _id: 0,
            name: {
                $ifNull: [{ $arrayElemAt: ["$product.productName", 0] }, "$name"]
            },
            image: 1,
            units: 1,
            revenue: 1,
            orders: { $size: "$orderIds" },
            brand: { $arrayElemAt: ["$product.brand", 0] },
            category: { $arrayElemAt: ["$product.category", 0] }
        }
    }
];

// field = "category" or "brand" (both are plain strings on Product)
const groupedPipeline = (orderMatch, field) => [
    { $match: orderMatch },
    ...soldItemStages,
    {
        $lookup: {
            from: Product.collection.name,
            localField: "items.product",
            foreignField: "_id",
            as: "product"
        }
    },
    { $unwind: "$product" },
    {
        $addFields: {
            groupName: { $trim: { input: `$product.${field}` } }
        }
    },
    { $match: { groupName: { $nin: [null, ""] } } },
    {
        $group: {
            _id: { $toLower: "$groupName" },
            name: { $first: "$groupName" },
            productIds: { $addToSet: "$items.product" },
            ...unitsAndRevenue
        }
    },
    ...rankStages,
    {
        $project: {
            _id: 0,
            name: 1,
            units: 1,
            revenue: 1,
            orders: { $size: "$orderIds" },
            products: { $size: "$productIds" }
        }
    }
];

export const getBestSellers = async (req, res) => {
    try {
        const type = SELLER_TYPES.includes(req.query.type)
            ? req.query.type
            : "products";

        const period = SELLER_PERIODS.includes(req.query.period)
            ? req.query.period
            : "all";

        const since = sellerStartDate(period);

        // Same rule as the Sales Report and the sales chart. Keep them in sync.
        const orderMatch = {
            ...confirmedOrdersFilter,
            orderStatus: { $ne: "CANCELLED" },
            paymentStatus: { $nin: ["FAILED", "REFUNDED"] },
            ...(since ? { createdAt: { $gte: since } } : {})
        };

        let pipeline;

        if (type === "products") {
            pipeline = productsPipeline(orderMatch);
        } else if (type === "categories") {
            pipeline = groupedPipeline(orderMatch, "category");
        } else {
            pipeline = groupedPipeline(orderMatch, "brand");
        }

        const rows = await Order.aggregate(pipeline);

        const items = rows.map((row) => {
            let subtitle = "";

            if (type === "products") {
                subtitle = [row.brand, row.category].filter(Boolean).join(" · ");
            } else {
                subtitle = `${row.products} product${row.products === 1 ? "" : "s"} sold`;
            }

            return {
                name: row.name || "Unnamed",
                image: type === "products" ? row.image || "" : "",
                subtitle,
                units: row.units || 0,
                orders: row.orders || 0,
                revenue: round2(row.revenue || 0)
            };
        });

        return res.json({ type, period, items });
    } catch (error) {
        console.error("Best sellers error:", error);

        return res.status(500).json({
            message: "Unable to load best sellers."
        });
    }
};
