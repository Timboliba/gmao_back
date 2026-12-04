require('dotenv').config({path: '../.env'});
const { pool } = require('./db/index');
const formData = {
    sku: 'SKU-123',
    category: 'Mécanique',
    name: 'Roulement Test',
    manufacturer: 'SKF',
    model: '6205',
    unit: 'Unité',
    quantity: "10",
    min_quantity: "5",
    warehouse: 'Main A',
    location: '12B',
    price: "15.00",
    supplier: 'Supplier A',
    tax_rate: "20.0"
};
const { sku, category, name, manufacturer, model, unit, quantity, min_quantity, warehouse, location, price, supplier, tax_rate } = formData;
pool.query(
      `INSERT INTO spare_parts (
        sku, category, name, manufacturer, model, unit, 
        quantity, min_quantity, warehouse, location, price, supplier, tax_rate
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
      [
        sku || null, 
        category || null, 
        name, 
        manufacturer || null, 
        model || null, 
        unit || 'Unité', 
        quantity || 0, 
        min_quantity || 5, 
        warehouse || null, 
        location || null, 
        price || 0, 
        supplier || null, 
        tax_rate || 20.0
      ]
).then(res => console.log(res.rows)).catch(err => console.error(err)).finally(() => pool.end());
