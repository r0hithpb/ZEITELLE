import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";

import Order from "../../models/orderModel.js";
import { confirmedOrdersFilter } from "../../services/orderVisibilityService.js";

const PAGE_SIZE = 10;
const VALID_PERIODS = ["daily", "weekly", "yearly", "custom"];

const ORDER_FIELDS =
    "orderId createdAt user originalTotal discount couponCode couponDiscount totalAmount paymentMethod orderStatus";

/* =========================================
   HELPERS
========================================= */

const round2 = (value) =>
    Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const formatINR = (value) =>
    "₹" +
    Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

// The standard PDF font has no ₹ glyph, so PDFs use "Rs." (same as the invoice)
const formatRs = (value) =>
    "Rs. " +
    Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

const startOfDay = (date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);

const endOfDay = (date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);

// "2026-11-28" -> Date (local time). Returns null for anything invalid.
const parseDateInput = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;

    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);

    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
};

const shortDate = (date) =>
    new Date(date).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });

const customerName = (order) =>
    order.user
        ? [order.user.firstName, order.user.lastName]
              .filter(Boolean)
              .join(" ") || "Customer"
        : "Customer unavailable";

const fileDateStamp = () => {
    const now = new Date();

    return [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0")
    ].join("-");
};

// Works out the date range for the selected report type.
const resolveRange = (period, startInput, endInput) => {
    const now = new Date();
    const today = startOfDay(now);

    if (period === "daily") {
        return {
            start: today,
            end: endOfDay(now),
            label: "Daily Report",
            text: `Today, ${shortDate(now)}`
        };
    }

    if (period === "weekly") {
        const weekStart = new Date(today);
        weekStart.setDate(weekStart.getDate() - 6);

        return {
            start: weekStart,
            end: endOfDay(now),
            label: "Weekly Report",
            text: `${shortDate(weekStart)} - ${shortDate(now)} (last 7 days)`
        };
    }

    if (period === "yearly") {
        const yearStart = new Date(now.getFullYear(), 0, 1);

        return {
            start: yearStart,
            end: endOfDay(now),
            label: "Yearly Report",
            text: `${now.getFullYear()} (${shortDate(yearStart)} - ${shortDate(now)})`
        };
    }

    // Custom range
    const start = parseDateInput(startInput);
    const end = parseDateInput(endInput);

    if (!start || !end) {
        return { error: "Please select both a start date and an end date." };
    }

    if (start > end) {
        return { error: "The start date cannot be after the end date." };
    }

    return {
        start: startOfDay(start),
        end: endOfDay(end),
        label: "Custom Report",
        text: `${shortDate(start)} - ${shortDate(end)}`
    };
};

const emptySummary = () => ({
    totalOrders: 0,
    itemsSold: 0,
    grossAmount: 0,
    offerDiscount: 0,
    couponDiscount: 0,
    totalDiscount: 0,
    netAmount: 0,
    couponOrders: 0
});

// Totals for every order that matches the filter
const getSummary = async (match) => {
    const result = await Order.aggregate([
        { $match: match },
        {
            $group: {
                _id: null,
                totalOrders: { $sum: 1 },
                grossAmount: { $sum: "$originalTotal" },
                offerDiscount: { $sum: "$discount" },
                couponDiscount: { $sum: "$couponDiscount" },
                netAmount: { $sum: "$totalAmount" },
                couponOrders: {
                    $sum: {
                        $cond: [{ $gt: ["$couponDiscount", 0] }, 1, 0]
                    }
                },
                itemsSold: {
                    $sum: {
                        $reduce: {
                            input: "$items",
                            initialValue: 0,
                            in: {
                                $add: [
                                    "$$value",
                                    {
                                        $cond: [
                                            { $eq: ["$$this.status", "CANCELLED"] },
                                            0,
                                            "$$this.quantity"
                                        ]
                                    }
                                ]
                            }
                        }
                    }
                }
            }
        }
    ]);

    const raw = result[0];

    if (!raw) return emptySummary();

    return {
        totalOrders: raw.totalOrders || 0,
        itemsSold: raw.itemsSold || 0,
        grossAmount: round2(raw.grossAmount || 0),
        offerDiscount: round2(raw.offerDiscount || 0),
        couponDiscount: round2(raw.couponDiscount || 0),
        totalDiscount: round2(
            (raw.offerDiscount || 0) + (raw.couponDiscount || 0)
        ),
        netAmount: round2(raw.netAmount || 0),
        couponOrders: raw.couponOrders || 0
    };
};

// Shared by the page and both downloads, so they always agree
const buildReport = async (query) => {
    const period = VALID_PERIODS.includes(query.period)
        ? query.period
        : "daily";

    const startDate = String(query.startDate || "").trim();
    const endDate = String(query.endDate || "").trim();

    const range = resolveRange(period, startDate, endDate);

    if (range.error) {
        return { period, startDate, endDate, error: range.error };
    }

    // A sale = a confirmed order that was not cancelled, failed or refunded in full
    const match = {
        ...confirmedOrdersFilter,
        orderStatus: { $ne: "CANCELLED" },
        paymentStatus: { $nin: ["FAILED", "REFUNDED"] },
        createdAt: { $gte: range.start, $lte: range.end }
    };

    const summary = await getSummary(match);

    return { period, startDate, endDate, range, match, summary };
};

const fetchAllOrders = (match) =>
    Order.find(match)
        .select(ORDER_FIELDS)
        .populate("user", "firstName lastName email")
        .sort({ createdAt: -1 })
        .lean();

// Sends the admin back to the report page when the filter is invalid
const redirectToReport = (res, query) => {
    const params = new URLSearchParams();

    ["period", "startDate", "endDate"].forEach((key) => {
        if (query[key]) params.set(key, String(query[key]));
    });

    return res.redirect(`/admin/sales-report?${params.toString()}`);
};


/* =========================================
   REPORT PAGE
========================================= */

export const getSalesReport = async (req, res) => {
    try {
        const currentPage = Math.max(
            1,
            parseInt(req.query.page, 10) || 1
        );

        const report = await buildReport(req.query);

        const baseRender = {
            period: report.period,
            startDate: report.startDate,
            endDate: report.endDate,
            formatINR,
            pageSize: PAGE_SIZE
        };

        // Invalid custom dates: show the page with a message, no data
        if (report.error) {
            return res.render("admin/salesReport", {
                ...baseRender,
                rangeLabel: "Custom Report",
                rangeText: "No range selected",
                filterError: report.error,
                summary: emptySummary(),
                orders: [],
                currentPage: 1,
                totalPages: 1,
                queryString: ""
            });
        }

        const totalPages = Math.max(
            1,
            Math.ceil(report.summary.totalOrders / PAGE_SIZE)
        );
        const page = Math.min(currentPage, totalPages);

        const orders = await Order.find(report.match)
            .select(ORDER_FIELDS)
            .populate("user", "firstName lastName email")
            .sort({ createdAt: -1 })
            .skip((page - 1) * PAGE_SIZE)
            .limit(PAGE_SIZE)
            .lean();

        // Keeps the filters when moving between pages and for downloads
        const query = new URLSearchParams({ period: report.period });
        if (report.period === "custom") {
            query.set("startDate", report.startDate);
            query.set("endDate", report.endDate);
        }

        return res.render("admin/salesReport", {
            ...baseRender,
            rangeLabel: report.range.label,
            rangeText: report.range.text,
            filterError: "",
            summary: report.summary,
            orders,
            currentPage: page,
            totalPages,
            queryString: query.toString()
        });
    } catch (error) {
        console.error("Sales report error:", error);

        return res.status(500).send("Unable to load the sales report.");
    }
};


/* =========================================
   PDF DOWNLOAD
========================================= */

export const downloadSalesReportPdf = async (req, res) => {
    try {
        const report = await buildReport(req.query);

        if (report.error) {
            return redirectToReport(res, req.query);
        }

        const orders = await fetchAllOrders(report.match);
        const { summary, range } = report;

        const doc = new PDFDocument({
            size: "A4",
            layout: "landscape",
            margin: 36
        });

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="ZEITELLE-Sales-Report-${report.period}-${fileDateStamp()}.pdf"`
        );

        doc.pipe(res);

        const left = doc.page.margins.left;
        const bottomLimit = doc.page.height - doc.page.margins.bottom;

        // ---------- Title ----------
        doc.font("Helvetica-Bold").fontSize(22)
            .text("ZEITELLE", { align: "center" });

        doc.font("Helvetica").fontSize(10)
            .text("SALES REPORT", { align: "center" });

        doc.moveDown(0.8);

        doc.font("Helvetica-Bold").fontSize(12)
            .text(range.label);

        doc.font("Helvetica").fontSize(10)
            .text(`Period: ${range.text}`)
            .text(`Generated: ${new Date().toLocaleString("en-IN")}`);

        doc.moveDown(0.8);

        // ---------- Summary ----------
        doc.font("Helvetica-Bold").fontSize(11).text("Summary");
        doc.moveDown(0.3);

        const summaryRows = [
            ["Overall sales count", String(summary.totalOrders)],
            ["Items sold", String(summary.itemsSold)],
            ["Gross amount", formatRs(summary.grossAmount)],
            ["Offer discount", formatRs(summary.offerDiscount)],
            [
                `Coupon deductions (${summary.couponOrders} order${summary.couponOrders === 1 ? "" : "s"})`,
                formatRs(summary.couponDiscount)
            ],
            ["Total discount", formatRs(summary.totalDiscount)],
            ["Order amount", formatRs(summary.netAmount)]
        ];

        doc.fontSize(10);

        summaryRows.forEach(([label, value]) => {
            const y = doc.y;

            doc.font("Helvetica").text(label, left, y, { width: 260 });
            doc.font("Helvetica-Bold").text(value, left + 260, y, { width: 200 });
            doc.y = y + 15;
        });

        doc.moveDown(1);

        // ---------- Table ----------
        const columns = [
            { title: "ORDER ID", width: 105, align: "left" },
            { title: "DATE", width: 70, align: "left" },
            { title: "CUSTOMER", width: 150, align: "left" },
            { title: "PAYMENT", width: 65, align: "left" },
            { title: "GROSS", width: 80, align: "right" },
            { title: "OFFER DISC.", width: 80, align: "right" },
            { title: "COUPON", width: 110, align: "left" },
            { title: "ORDER AMOUNT", width: 80, align: "right" }
        ];

        const rowHeight = 20;
        const cellPad = 4;

        const drawRow = (values, y, bold, shaded) => {
            const totalWidth = columns.reduce((sum, col) => sum + col.width, 0);

            if (shaded) {
                doc.rect(left, y, totalWidth, rowHeight).fill("#f1efe8");
                doc.fillColor("#000000");
            }

            doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);

            let x = left;

            columns.forEach((col, index) => {
                doc.text(
                    String(values[index] ?? ""),
                    x + cellPad,
                    y + 6,
                    {
                        width: col.width - cellPad * 2,
                        height: rowHeight - 6,
                        align: col.align,
                        ellipsis: true,
                        lineBreak: false
                    }
                );

                x += col.width;
            });

            doc.moveTo(left, y + rowHeight)
                .lineTo(left + totalWidth, y + rowHeight)
                .lineWidth(0.3)
                .strokeColor("#cccccc")
                .stroke();

            doc.fillColor("#000000");
        };

        const drawHeader = (y) => {
            drawRow(columns.map((col) => col.title), y, true, true);
        };

        let y = doc.y;

        if (y + rowHeight * 3 > bottomLimit) {
            doc.addPage();
            y = doc.page.margins.top;
        }

        drawHeader(y);
        y += rowHeight;

        if (orders.length === 0) {
            doc.font("Helvetica").fontSize(10)
                .text("No sales found for the selected period.", left, y + 10);
        }

        orders.forEach((order) => {
            if (y + rowHeight > bottomLimit) {
                doc.addPage();
                y = doc.page.margins.top;
                drawHeader(y);
                y += rowHeight;
            }

            const couponText =
                order.couponDiscount > 0
                    ? `${order.couponCode || "COUPON"} (-${formatRs(order.couponDiscount)})`
                    : "-";

            drawRow(
                [
                    order.orderId,
                    shortDate(order.createdAt),
                    customerName(order),
                    order.paymentMethod,
                    formatRs(order.originalTotal),
                    formatRs(order.discount),
                    couponText,
                    formatRs(order.totalAmount)
                ],
                y,
                false,
                false
            );

            y += rowHeight;
        });

        doc.end();
    } catch (error) {
        console.error("Sales report PDF error:", error);

        if (!res.headersSent) {
            return res.status(500).send("Unable to generate the PDF report.");
        }

        res.end();
    }
};


/* =========================================
   EXCEL DOWNLOAD
========================================= */

export const downloadSalesReportExcel = async (req, res) => {
    try {
        const report = await buildReport(req.query);

        if (report.error) {
            return redirectToReport(res, req.query);
        }

        const orders = await fetchAllOrders(report.match);
        const { summary, range } = report;

        const workbook = new ExcelJS.Workbook();
        workbook.creator = "Zeitelle";
        workbook.created = new Date();

        const sheet = workbook.addWorksheet("Sales Report");

        const moneyFormat = "#,##0.00";

        // ---------- Title ----------
        sheet.mergeCells("A1:H1");
        sheet.getCell("A1").value = "ZEITELLE - SALES REPORT";
        sheet.getCell("A1").font = { bold: true, size: 16 };

        sheet.getCell("A2").value = range.label;
        sheet.getCell("A2").font = { bold: true };

        sheet.getCell("A3").value = `Period: ${range.text}`;
        sheet.getCell("A4").value = `Generated: ${new Date().toLocaleString("en-IN")}`;

        // ---------- Summary ----------
        const summaryRows = [
            ["Overall sales count", summary.totalOrders, false],
            ["Items sold", summary.itemsSold, false],
            ["Gross amount (Rs.)", summary.grossAmount, true],
            ["Offer discount (Rs.)", summary.offerDiscount, true],
            ["Coupon deductions (Rs.)", summary.couponDiscount, true],
            ["Total discount (Rs.)", summary.totalDiscount, true],
            ["Order amount (Rs.)", summary.netAmount, true]
        ];

        let rowNumber = 6;

        summaryRows.forEach(([label, value, isMoney]) => {
            sheet.getCell(`A${rowNumber}`).value = label;
            sheet.getCell(`A${rowNumber}`).font = { bold: true };

            const valueCell = sheet.getCell(`C${rowNumber}`);
            valueCell.value = value;
            if (isMoney) valueCell.numFmt = moneyFormat;
            valueCell.alignment = { horizontal: "right" };

            rowNumber += 1;
        });

        // ---------- Table ----------
        const headerRowNumber = rowNumber + 1;

        const headers = [
            "Order ID",
            "Date",
            "Customer",
            "Payment",
            "Gross (Rs.)",
            "Offer Discount (Rs.)",
            "Coupon",
            "Order Amount (Rs.)"
        ];

        const headerRow = sheet.getRow(headerRowNumber);

        headers.forEach((title, index) => {
            const cell = headerRow.getCell(index + 1);

            cell.value = title;
            cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
            cell.fill = {
                type: "pattern",
                pattern: "solid",
                fgColor: { argb: "FF191A17" }
            };
            cell.alignment = { vertical: "middle", horizontal: index >= 4 && index !== 6 ? "right" : "left" };
        });

        headerRow.height = 22;

        orders.forEach((order, index) => {
            const row = sheet.getRow(headerRowNumber + 1 + index);

            const couponText =
                order.couponDiscount > 0
                    ? `${order.couponCode || "COUPON"} (-${Number(order.couponDiscount).toFixed(2)})`
                    : "-";

            row.getCell(1).value = order.orderId;
            row.getCell(2).value = shortDate(order.createdAt);
            row.getCell(3).value = customerName(order);
            row.getCell(4).value = order.paymentMethod;
            row.getCell(5).value = Number(order.originalTotal) || 0;
            row.getCell(6).value = Number(order.discount) || 0;
            row.getCell(7).value = couponText;
            row.getCell(8).value = Number(order.totalAmount) || 0;

            [5, 6, 8].forEach((col) => {
                row.getCell(col).numFmt = moneyFormat;
            });
        });

        // ---------- Totals row ----------
        if (orders.length > 0) {
            const totalRow = sheet.getRow(headerRowNumber + orders.length + 1);

            totalRow.getCell(1).value = "TOTAL";
            totalRow.getCell(5).value = summary.grossAmount;
            totalRow.getCell(6).value = summary.offerDiscount;
            totalRow.getCell(7).value = `Coupons: -${summary.couponDiscount.toFixed(2)}`;
            totalRow.getCell(8).value = summary.netAmount;

            [5, 6, 8].forEach((col) => {
                totalRow.getCell(col).numFmt = moneyFormat;
            });

            totalRow.eachCell((cell) => {
                cell.font = { bold: true };
                cell.border = { top: { style: "thin" } };
            });
        }

        // ---------- Column widths ----------
        [18, 14, 26, 12, 16, 20, 26, 20].forEach((width, index) => {
            sheet.getColumn(index + 1).width = width;
        });

        sheet.views = [{ state: "frozen", ySplit: headerRowNumber }];

        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="ZEITELLE-Sales-Report-${report.period}-${fileDateStamp()}.xlsx"`
        );

        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error("Sales report Excel error:", error);

        if (!res.headersSent) {
            return res.status(500).send("Unable to generate the Excel report.");
        }

        res.end();
    }
};