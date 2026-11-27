import PDFDocument from "pdfkit";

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

    const money = (value) =>
        `Rs. ${Number(value || 0).toLocaleString("en-IN", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })}`;

    const address = order.deliveryAddress || {};

    // HEADER
    doc
        .font("Helvetica-Bold")
        .fontSize(25)
        .text("ZEITELLE", { align: "center" });

    doc
        .font("Helvetica")
        .fontSize(10)
        .text("TIMELESS ELEGANCE", { align: "center" });

    doc.moveDown(1.5);

    doc
        .font("Helvetica-Bold")
        .fontSize(18)
        .text("INVOICE", { align: "center" });

    doc.moveDown();

    // ORDER INFORMATION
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

    doc.moveDown();

    // CUSTOMER ADDRESS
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

    // ITEM TABLE
    const tableTop = doc.y;
    const columns = {
        item: 45,
        size: 285,
        quantity: 365,
        price: 420,
        total: 500
    };

    doc.font("Helvetica-Bold").fontSize(9);

    doc.text("Product", columns.item, tableTop);
    doc.text("Size", columns.size, tableTop);
    doc.text("Qty", columns.quantity, tableTop);
    doc.text("Price", columns.price, tableTop);
    doc.text("Total", columns.total, tableTop);

    doc
        .moveTo(45, tableTop + 17)
        .lineTo(550, tableTop + 17)
        .stroke();

    let y = tableTop + 25;

    order.items.forEach((item) => {
        if (y > 700) {
            doc.addPage();
            y = 50;
        }

        const quantity = Number(item.quantity || 0);
        const price = Number(item.price || 0);
        const itemTotal = price * quantity;

        doc.font("Helvetica").fontSize(9);

        doc.text(item.productName || "Product", columns.item, y, {
            width: 230
        });

        doc.text(item.size || "-", columns.size, y);
        doc.text(String(quantity), columns.quantity, y);
        doc.text(money(price), columns.price, y);
        doc.text(money(itemTotal), columns.total, y);

        y = doc.y > y ? doc.y + 12 : y + 25;
    });

    doc.moveDown(1.5);

    // PRICE SUMMARY
    if (doc.y > 650) {
        doc.addPage();
    }

    doc.moveDown();

    const summaryX = 340;

    doc.font("Helvetica").fontSize(10);

    doc.text("Subtotal:", summaryX, doc.y, { continued: true });
    doc.text(money(order.subtotal), { align: "right" });

    doc.text("GST (included):", summaryX, doc.y, { continued: true });
    doc.text(money(order.taxAmount), { align: "right" });

    doc.text("Shipping Charge:", summaryX, doc.y, { continued: true });
    doc.text(money(order.shippingCharge), { align: "right" });

    if (Number(order.discount || 0) > 0) {
        doc.text("Discount:", summaryX, doc.y, { continued: true });
        doc.text(`- ${money(order.discount)}`, { align: "right" });
    }

    doc.moveDown(0.5);

    doc.font("Helvetica-Bold").fontSize(12);

    doc.text("Grand Total:", summaryX, doc.y, { continued: true });
    doc.text(money(order.totalAmount), { align: "right" });

    doc.moveDown(3);

    doc
        .font("Helvetica")
        .fontSize(9)
        .text("Thank you for shopping with ZEITELLE.", {
            align: "center"
        });

    doc.end();
};