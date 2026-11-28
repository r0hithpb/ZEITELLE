import PDFDocument from "pdfkit";

// Must match TAX_RATE in services/orderPricingService.js.
// Prices in ZEITELLE already include GST (tax-inclusive pricing).
const GST_RATE = 18;

const round2 = (value) =>
    Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const money = (value) =>
    `Rs. ${Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;

const sameState = (a, b) =>
    String(a || "").trim().toLowerCase() ===
    String(b || "").trim().toLowerCase();

/**
 * Splits GST out of the tax-inclusive item prices.
 *
 * The order's stored taxAmount is the source of truth (it is what the
 * order pages already show). The per-item GST is shared out so the
 * invoice lines always add up exactly to that stored amount.
 */
const buildGstBreakdown = (order) => {
    const items = (order.items || []).map((item) => {
        const quantity = Number(item.quantity || 0);
        const lineTotal = round2(Number(item.price || 0) * quantity);

        return {
            item,
            quantity,
            lineTotal,
            gst: round2((lineTotal * GST_RATE) / (100 + GST_RATE))
        };
    });

    const totalGst = round2(order.taxAmount || 0);

    // Put any rounding difference on the last line
    if (items.length > 0) {
        const allocated = round2(items.reduce((sum, line) => sum + line.gst, 0));
        const last = items[items.length - 1];

        last.gst = round2(Math.max(last.gst + (totalGst - allocated), 0));
    }

    items.forEach((line) => {
        line.taxable = round2(line.lineTotal - line.gst);
    });

    const itemsTotal = round2(items.reduce((sum, line) => sum + line.lineTotal, 0));

    return {
        items,
        itemsTotal,
        totalGst,
        taxableValue: round2(itemsTotal - totalGst)
    };
};

export const generateInvoicePdf = (order, res) => {
    const doc = new PDFDocument({
        size: "A4",
        margin: 45
    });

    const fileName = `ZEITELLE-Invoice-${order.orderId}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
        "Content-Disposition",
        `attachment; filename="${fileName}"`
    );

    doc.pipe(res);

    // Optional seller details (set these in .env)
    const seller = {
        state: process.env.SELLER_STATE || "Kerala",
        gstin: process.env.SELLER_GSTIN || "",
        address: process.env.SELLER_ADDRESS || ""
    };

    const address = order.deliveryAddress || {};

    // Same state as the seller -> CGST + SGST, otherwise -> IGST
    const isIntraState = sameState(address.state, seller.state);

    const gst = buildGstBreakdown(order);

    // ========================================
    // HEADER
    // ========================================
    doc
        .font("Helvetica-Bold")
        .fontSize(25)
        .text("ZEITELLE", { align: "center" });

    doc
        .font("Helvetica")
        .fontSize(10)
        .text("TIMELESS ELEGANCE", { align: "center" });

    if (seller.address) {
        doc.fontSize(9).text(seller.address, { align: "center" });
    }

    if (seller.gstin) {
        doc.fontSize(9).text(`GSTIN: ${seller.gstin}`, { align: "center" });
    }

    doc.moveDown(1.2);

    doc
        .font("Helvetica-Bold")
        .fontSize(18)
        .text("TAX INVOICE", { align: "center" });

    doc.moveDown();

    // ========================================
    // ORDER INFORMATION
    // ========================================
    doc.font("Helvetica-Bold").fontSize(11).text("Order Information");

    doc.font("Helvetica").fontSize(10);

    doc.text(`Invoice No: ${order.orderId || order._id}`);
    doc.text(
        `Order Date: ${
            order.createdAt
                ? new Date(order.createdAt).toLocaleDateString("en-IN")
                : "N/A"
        }`
    );
    doc.text(`Payment Method: ${order.paymentMethod || "N/A"}`);
    doc.text(`Payment Status: ${order.paymentStatus || "N/A"}`);
    doc.text(
        `Place of Supply: ${address.state || "N/A"} (${
            isIntraState ? "Intra-state" : "Inter-state"
        })`
    );

    doc.moveDown();

    // ========================================
    // CUSTOMER ADDRESS
    // ========================================
    doc.font("Helvetica-Bold").fontSize(11).text("Billing / Delivery Address");

    doc.font("Helvetica").fontSize(10);

    doc.text(address.fullName || "N/A");
    doc.text(address.street || "");
    doc.text(
        [address.city, address.state, address.pincode]
            .filter(Boolean)
            .join(", ")
    );
    doc.text(`Phone: ${address.phone || "N/A"}`);

    doc.moveDown(1.5);

    // ========================================
    // ITEM TABLE (with GST per item)
    // ========================================
    const cols = {
        product: { x: 45, w: 165 },
        size: { x: 215, w: 40 },
        qty: { x: 258, w: 30 },
        taxable: { x: 292, w: 82 },
        gst: { x: 378, w: 80 },
        total: { x: 462, w: 88 }
    };

    const drawTableHeader = (top) => {
        doc.font("Helvetica-Bold").fontSize(9);

        doc.text("Product", cols.product.x, top, { width: cols.product.w, lineBreak: false });
        doc.text("Size", cols.size.x, top, { width: cols.size.w, lineBreak: false });
        doc.text("Qty", cols.qty.x, top, { width: cols.qty.w, align: "right", lineBreak: false });
        doc.text("Taxable Value", cols.taxable.x, top, { width: cols.taxable.w, align: "right", lineBreak: false });
        doc.text(`GST (${GST_RATE}%)`, cols.gst.x, top, { width: cols.gst.w, align: "right", lineBreak: false });
        doc.text("Total", cols.total.x, top, { width: cols.total.w, align: "right", lineBreak: false });

        doc
            .moveTo(45, top + 15)
            .lineTo(550, top + 15)
            .stroke();

        return top + 24;
    };

    let y = drawTableHeader(doc.y);

    gst.items.forEach((line) => {
        const name = line.item.productName || "Product";

        doc.font("Helvetica").fontSize(9);

        const nameHeight = doc.heightOfString(name, { width: cols.product.w });
        const rowHeight = Math.max(nameHeight, 12) + 10;

        if (y + rowHeight > 740) {
            doc.addPage();
            y = drawTableHeader(50);
            doc.font("Helvetica").fontSize(9);
        }

        doc.text(name, cols.product.x, y, { width: cols.product.w });
        doc.text(String(line.item.size || "-"), cols.size.x, y, { width: cols.size.w, lineBreak: false });
        doc.text(String(line.quantity), cols.qty.x, y, { width: cols.qty.w, align: "right", lineBreak: false });
        doc.text(money(line.taxable), cols.taxable.x, y, { width: cols.taxable.w, align: "right", lineBreak: false });
        doc.text(money(line.gst), cols.gst.x, y, { width: cols.gst.w, align: "right", lineBreak: false });
        doc.text(money(line.lineTotal), cols.total.x, y, { width: cols.total.w, align: "right", lineBreak: false });

        y += rowHeight;
    });

    doc
        .moveTo(45, y - 4)
        .lineTo(550, y - 4)
        .stroke();

    y += 10;

    // ========================================
    // PRICE SUMMARY + GST SUMMARY
    // ========================================
    const LABEL_X = 300;
    const LABEL_W = 150;
    const VALUE_X = 450;
    const VALUE_W = 100;

    const ensureSpace = (needed) => {
        if (y + needed > 760) {
            doc.addPage();
            y = 50;
        }
    };

    const row = (label, value, { bold = false, size = 10 } = {}) => {
        doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);

        doc.text(label, LABEL_X, y, { width: LABEL_W, lineBreak: false });
        doc.text(value, VALUE_X, y, { width: VALUE_W, align: "right", lineBreak: false });

        y += bold ? 22 : 16;
    };

    const couponDiscount = Number(order.couponDiscount || 0);
    const shippingCharge = Number(order.shippingCharge || 0);

    // Room for the whole summary block so it is never split across pages
    ensureSpace(230);

    row("Items Total (incl. GST):", money(gst.itemsTotal));

    if (couponDiscount > 0) {
        row(
            order.couponCode ? `Coupon (${order.couponCode}):` : "Coupon Discount:",
            `- ${money(couponDiscount)}`
        );
    }

    row("Shipping Charge:", shippingCharge > 0 ? money(shippingCharge) : "Free");

    y += 4;

    doc
        .moveTo(LABEL_X, y - 2)
        .lineTo(550, y - 2)
        .stroke();

    y += 4;

    row("Grand Total:", money(order.totalAmount), { bold: true, size: 12 });

    y += 12;

    // GST summary
    doc.font("Helvetica-Bold").fontSize(10);
    doc.text("GST Summary", LABEL_X, y, { width: 250, lineBreak: false });
    y += 18;

    row("Taxable Value:", money(gst.taxableValue), { size: 9 });

    if (isIntraState) {
        const cgst = round2(gst.totalGst / 2);
        const sgst = round2(gst.totalGst - cgst);

        row(`CGST (${GST_RATE / 2}%):`, money(cgst), { size: 9 });
        row(`SGST (${GST_RATE / 2}%):`, money(sgst), { size: 9 });
        row("Total GST:", money(gst.totalGst), { size: 9 });
    } else {
        row(`IGST (${GST_RATE}%):`, money(gst.totalGst), { size: 9 });
    }

    y += 10;

    // Notes
    doc.font("Helvetica").fontSize(8).fillColor("#555555");

    doc.text(
        `GST at ${GST_RATE}% is already included in the product prices shown above.`,
        45,
        y,
        { width: 505, lineBreak: false }
    );
    y += 12;

    if (Number(order.discount || 0) > 0) {
        doc.text(
            `You saved ${money(order.discount)} on this order through offers (already reflected in the prices).`,
            45,
            y,
            { width: 505, lineBreak: false }
        );
        y += 12;
    }

    doc.fillColor("#000000");

    y += 24;

    doc
        .font("Helvetica")
        .fontSize(9)
        .text("Thank you for shopping with ZEITELLE.", 45, y, {
            width: 505,
            align: "center"
        });

    doc.end();
};