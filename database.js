// ============ CONEXIÓN A SUPABASE ============
const SUPABASE_URL = 'https://bkxreeveveazzmpxamtc.supabase.co'
const SUPABASE_KEY = 'sb_publishable_ytZ42rK9Rr0RGTNkNYCQ8Q_eaMXc51C'
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

// ============ UTILIDAD: localStorage seguro ============
// Evita errores en Opera GX, Safari, Edge y navegadores con restricciones
function safeGet(key, fallback = null) {
    try {
        const val = localStorage.getItem(key)
        if (val === null || val === undefined || val === 'undefined' || val === 'null') return fallback
        return JSON.parse(val)
    } catch (e) {
        console.warn(`[localStorage] Error leyendo "${key}":`, e)
        return fallback
    }
}

function safeSet(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value))
        return true
    } catch (e) {
        console.warn(`[localStorage] Error guardando "${key}":`, e)
        return false
    }
}

function safeRemove(key) {
    try { localStorage.removeItem(key) } catch (e) {}
}

// ============ INICIALIZACIÓN ============
async function initDB() {
    try {
        await getSettings()
        checkDeliveryReminders()
        setInterval(checkDeliveryReminders, 60000)
    } catch (e) {
        console.error('[initDB]', e)
    }
}

// ============ PRODUCTOS ============
async function getProducts() {
    try {
        const { data, error } = await db
            .from('products')
            .select('*')
            .eq('active', true)
            .order('category')
        if (error) { console.error('getProducts:', error); return {} }
        const grouped = {}
        ;(data || []).forEach(p => {
            if (!grouped[p.category]) grouped[p.category] = []
            grouped[p.category].push(p)
        })
        return grouped
    } catch (e) {
        console.error('[getProducts]', e)
        return {}
    }
}

async function addProduct(product) {
    try {
        const { data, error } = await db
            .from('products')
            .insert(product)
            .select()
            .single()
        if (error) { console.error('addProduct:', error); return null }
        window.dispatchEvent(new Event('productsUpdated'))
        return data
    } catch (e) {
        console.error('[addProduct]', e)
        return null
    }
}

async function updateProduct(id, changes) {
    try {
        const { data, error } = await db
            .from('products')
            .update(changes)
            .eq('id', id)
            .select()
            .single()
        if (error) { console.error('updateProduct:', error); return null }
        window.dispatchEvent(new Event('productsUpdated'))
        return data
    } catch (e) {
        console.error('[updateProduct]', e)
        return null
    }
}

async function deleteProduct(id) {
    try {
        await db.from('products').update({ active: false }).eq('id', id)
        window.dispatchEvent(new Event('productsUpdated'))
    } catch (e) {
        console.error('[deleteProduct]', e)
    }
}

async function saveProducts(products) {
    try {
        for (const [category, items] of Object.entries(products)) {
            for (const product of items) {
                if (product.id && typeof product.id === 'string') {
                    await db.from('products').update({ ...product, category }).eq('id', product.id)
                } else {
                    await db.from('products').insert({ ...product, category })
                }
            }
        }
        window.dispatchEvent(new Event('productsUpdated'))
    } catch (e) {
        console.error('[saveProducts]', e)
    }
}

// ============ IMÁGENES ============
async function saveProductImage(productId, imageData) {
    try {
        await db.from('products').update({ image_url: imageData }).eq('id', productId)
        window.dispatchEvent(new Event('imagesUpdated'))
    } catch (e) { console.error('[saveProductImage]', e) }
}

async function deleteProductImage(productId) {
    try {
        await db.from('products').update({ image_url: null }).eq('id', productId)
        window.dispatchEvent(new Event('imagesUpdated'))
    } catch (e) { console.error('[deleteProductImage]', e) }
}

function getProductImages() { return {} }
function getProductImagesList(productId) { return [] }

// ============ ÓRDENES ============
async function getOrders() {
    try {
        const { data, error } = await db
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false })
        if (error) { console.error('getOrders:', error); return [] }
        return data || []
    } catch (e) {
        console.error('[getOrders]', e)
        return []
    }
}

async function addOrder(order) {
    try {
        const newOrder = {
            customer_name:    order.customerName,
            customer_phone:   order.customerPhone,
            items:            order.items,
            total:            order.total,
            delivery_cost:    order.deliveryCost || 0,
            status:           'pendiente',
            payment_method:   order.paymentMethod,
            delivery_address: order.deliveryAddress || '',
            scheduled_at:     order.scheduledAt || null,
        }
        const { data, error } = await db
            .from('orders')
            .insert(newOrder)
            .select()
            .single()
        if (error) { console.error('addOrder:', error); return null }
        addActivityLog('Nuevo pedido', `Pedido #${data.order_number} creado`, 'order')
        if (order.generateInvoice) generateInvoice(data)
        window.dispatchEvent(new Event('ordersUpdated'))
        return data
    } catch (e) {
        console.error('[addOrder]', e)
        return null
    }
}

async function updateOrderStatus(orderId, newStatus, note = '') {
    try {
        const { data, error } = await db
            .from('orders')
            .update({ status: newStatus })
            .eq('id', orderId)
            .select()
            .single()
        if (error) { console.error('updateOrderStatus:', error); return null }
        if (data.customer_phone) {
            notifyCustomerStatusChange(data.customer_phone, data.order_number, newStatus)
        }
        addActivityLog('Estado actualizado', `Pedido #${data.order_number} cambió a ${newStatus}`, 'order')
        window.dispatchEvent(new Event('ordersUpdated'))
        return data
    } catch (e) {
        console.error('[updateOrderStatus]', e)
        return null
    }
}

async function deleteOrder(orderId) {
    try {
        await db.from('orders').delete().eq('id', orderId)
        addActivityLog('Pedido eliminado', `Pedido #${orderId} eliminado`, 'order')
        window.dispatchEvent(new Event('ordersUpdated'))
    } catch (e) { console.error('[deleteOrder]', e) }
}

async function saveOrders(orders) {
    try {
        for (const order of orders) {
            await db.from('orders').update(order).eq('id', order.id)
        }
        window.dispatchEvent(new Event('ordersUpdated'))
    } catch (e) { console.error('[saveOrders]', e) }
}

async function scheduleDelivery(orderId, deliveryWindow, deliveryDate) {
    try {
        await db.from('orders').update({
            status:       'programado',
            scheduled_at: deliveryDate,
        }).eq('id', orderId)
    } catch (e) { console.error('[scheduleDelivery]', e) }
}

// ============ CLIENTES ============
async function getCustomers() {
    try {
        const { data, error } = await db
            .from('customers')
            .select('*')
            .order('total_spent', { ascending: false })
        if (error) { console.error('getCustomers:', error); return [] }
        return data || []
    } catch (e) { console.error('[getCustomers]', e); return [] }
}

async function upsertCustomer(phone, name, address) {
    try {
        const { data, error } = await db
            .from('customers')
            .upsert({ phone, name, address }, { onConflict: 'phone' })
            .select()
            .single()
        if (error) { console.error('upsertCustomer:', error); return null }
        return data
    } catch (e) { console.error('[upsertCustomer]', e); return null }
}

async function updateCustomerStats(phone, orderTotal) {
    try {
        const { data: customer } = await db
            .from('customers')
            .select('total_spent, order_count')
            .eq('phone', phone)
            .single()
        if (customer) {
            await db.from('customers').update({
                total_spent: (customer.total_spent || 0) + orderTotal,
                order_count: (customer.order_count || 0) + 1,
            }).eq('phone', phone)
        }
    } catch (e) { console.error('[updateCustomerStats]', e) }
}

// ============ NOTIFICACIONES AL CLIENTE ============
function notifyCustomerStatusChange(phone, orderNumber, status) {
    const statusMessages = {
        'pendiente':  '✅ Tu pedido ha sido recibido y está pendiente de confirmación',
        'confirmado': '✅ Tu pedido ha sido confirmado y está siendo preparado',
        'preparando': '👨‍🍳 Tu pedido está siendo preparado',
        'en_camino':  '🚚 ¡Tu pedido está en camino! Llegará en aprox. 10-15 minutos',
        'entregado':  '🎉 ¡Tu pedido ha sido entregado! Gracias por comprar en Kiosco',
        'rechazado':  '❌ Tu pedido ha sido rechazado. Contáctanos para más información'
    }
    const notifications = safeGet('kiosco_customer_notifications', {})
    if (!notifications[phone]) notifications[phone] = []
    notifications[phone].unshift({
        id:          Date.now(),
        orderNumber: orderNumber,
        status:      status,
        message:     statusMessages[status] || `Tu pedido #${orderNumber} cambió a: ${status}`,
        read:        false,
        date:        new Date().toISOString()
    })
    safeSet('kiosco_customer_notifications', notifications)
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
            new Notification('🛒 Actualización de tu pedido', {
                body: statusMessages[status] || `Pedido #${orderNumber} - ${status}`,
                icon: '/assets/icons/icon-192x192.png'
            })
        } catch (e) {}
    }
}

function getCustomerNotifications(phone) {
    return safeGet('kiosco_customer_notifications', {})[phone] || []
}

function markNotificationAsRead(phone, notificationId) {
    const notifications = safeGet('kiosco_customer_notifications', {})
    if (notifications[phone]) {
        notifications[phone] = notifications[phone].map(n =>
            n.id === notificationId ? { ...n, read: true } : n
        )
        safeSet('kiosco_customer_notifications', notifications)
    }
}

// ============ CONFIGURACIÓN ============
const DEFAULT_SETTINGS = {
    businessName:    'Kiosco',
    businessPhone:   '',
    deliveryCost:    3.0,
    freeDeliveryMin: 20,
    paymentMethods:  ['yape', 'plin', 'efectivo'],
    deliveryWindows: ['10:00-12:00', '12:00-14:00', '14:00-16:00', '16:00-18:00', '18:00-20:00'],
}

async function getSettings() {
    try {
        const { data, error } = await db
            .from('settings')
            .select('*')
            .eq('id', 1)
            .single()
        if (error) { console.error('getSettings:', error); return { ...DEFAULT_SETTINGS } }
        return {
            businessName:    data.business_name    || DEFAULT_SETTINGS.businessName,
            businessPhone:   data.business_phone   || DEFAULT_SETTINGS.businessPhone,
            deliveryCost:    data.delivery_cost    ?? DEFAULT_SETTINGS.deliveryCost,
            freeDeliveryMin: data.free_delivery_min ?? DEFAULT_SETTINGS.freeDeliveryMin,
            paymentMethods:  data.payment_methods  || DEFAULT_SETTINGS.paymentMethods,
            deliveryWindows: data.delivery_windows || DEFAULT_SETTINGS.deliveryWindows,
        }
    } catch (e) {
        console.error('[getSettings]', e)
        return { ...DEFAULT_SETTINGS }
    }
}

async function saveSettings(settings) {
    try {
        await db.from('settings').update({
            business_name:     settings.businessName,
            business_phone:    settings.businessPhone,
            delivery_cost:     settings.deliveryCost,
            free_delivery_min: settings.freeDeliveryMin,
            payment_methods:   settings.paymentMethods,
        }).eq('id', 1)
        window.dispatchEvent(new Event('settingsUpdated'))
    } catch (e) { console.error('[saveSettings]', e) }
}

// ============ MÉTODOS DE PAGO ============
async function getPaymentMethods() {
    const settings = await getSettings()
    return settings.paymentMethods || DEFAULT_SETTINGS.paymentMethods
}

function getPaymentMethodDetails(method) {
    const details = {
        'yape':          { name: 'Yape',                  icon: '📱', instructions: 'Escanea el QR o transfiere al +51 914 491 874' },
        'plin':          { name: 'Plin',                  icon: '📱', instructions: 'Transfiere al +51 914 491 874' },
        'transferencia': { name: 'Transferencia bancaria', icon: '🏦', instructions: 'BCP - Cuenta: 123-456-789' },
        'efectivo':      { name: 'Pago contra entrega',   icon: '💵', instructions: 'Paga al recibir tu pedido' }
    }
    return details[method] || { name: method, icon: '💳', instructions: '' }
}

function getPaymentMethodName(method) {
    return getPaymentMethodDetails(method).name
}

// ============ VENTANAS DE ENTREGA ============
async function getDeliveryWindows() {
    const settings = await getSettings()
    return settings.deliveryWindows || DEFAULT_SETTINGS.deliveryWindows
}

// ============ RECORDATORIOS ============
async function checkDeliveryReminders() {
    try {
        const orders = await getOrders()
        const now = new Date()
        orders.forEach(order => {
            if (order.status === 'programado' && order.scheduled_at) {
                const deliveryTime = new Date(order.scheduled_at)
                const hoursDiff = (deliveryTime - now) / (1000 * 60 * 60)
                if (hoursDiff <= 1 && hoursDiff > 0 && !order.notified_1hour) {
                    notifyCustomerDeliveryReminder(order.customer_phone, order.order_number, order.scheduled_at)
                    db.from('orders').update({ notified_1hour: true }).eq('id', order.id)
                }
                if (hoursDiff <= 0.5 && hoursDiff > 0 && !order.notified_30min) {
                    notifyCustomerDeliveryReminder(order.customer_phone, order.order_number, order.scheduled_at, true)
                    db.from('orders').update({ notified_30min: true }).eq('id', order.id)
                }
            }
        })
    } catch (e) { console.error('[checkDeliveryReminders]', e) }
}

function notifyCustomerDeliveryReminder(phone, orderNumber, scheduledAt, isUrgent = false) {
    const notifications = safeGet('kiosco_customer_notifications', {})
    if (!notifications[phone]) notifications[phone] = []
    notifications[phone].unshift({
        id:          Date.now(),
        orderNumber: orderNumber,
        status:      'recordatorio',
        message:     isUrgent
            ? `⏰ ¡Tu pedido #${orderNumber} llegará en 30 minutos!`
            : `⏰ Recordatorio: Tu pedido #${orderNumber} está próximo a llegar.`,
        read:        false,
        date:        new Date().toISOString()
    })
    safeSet('kiosco_customer_notifications', notifications)
}

// ============ REPORTES ============
async function getMostProfitableProducts(limit = 5) {
    try {
        const orders = await getOrders()
        const products = await getProducts()
        const productSales = {}
        orders.forEach(order => {
            ;(order.items || []).forEach(item => {
                let productCost = item.price * 0.6
                for (const cat of Object.values(products)) {
                    const found = cat.find(p => p.id === item.id)
                    if (found) { productCost = found.cost || productCost; break }
                }
                if (!productSales[item.id]) {
                    productSales[item.id] = { name: item.name, quantity: 0, revenue: 0, cost: 0, profit: 0 }
                }
                productSales[item.id].quantity += item.quantity
                productSales[item.id].revenue  += item.price * item.quantity
                productSales[item.id].cost     += productCost * item.quantity
                productSales[item.id].profit    = productSales[item.id].revenue - productSales[item.id].cost
            })
        })
        return Object.values(productSales).sort((a, b) => b.profit - a.profit).slice(0, limit)
    } catch (e) { console.error('[getMostProfitableProducts]', e); return [] }
}

async function getTopCustomers(limit = 5) {
    try {
        const { data, error } = await db
            .from('customers').select('*')
            .order('total_spent', { ascending: false }).limit(limit)
        if (error) { console.error('getTopCustomers:', error); return [] }
        return data || []
    } catch (e) { console.error('[getTopCustomers]', e); return [] }
}

async function getDailySales(days = 7) {
    try {
        const orders = await getOrders()
        const result = []
        const today = new Date()
        for (let i = days - 1; i >= 0; i--) {
            const date = new Date(today)
            date.setDate(today.getDate() - i)
            const dateStr = date.toISOString().split('T')[0]
            const dailyOrders = orders.filter(o => o.created_at?.startsWith(dateStr))
            result.push({
                date,
                total: dailyOrders.reduce((sum, o) => sum + (o.total || 0), 0),
                count: dailyOrders.length
            })
        }
        return result
    } catch (e) { console.error('[getDailySales]', e); return [] }
}

async function getSalesByMonth(months = 12) {
    try {
        const orders = await getOrders()
        const result = []
        const today = new Date()
        for (let i = months - 1; i >= 0; i--) {
            const date = new Date(today)
            date.setMonth(today.getMonth() - i)
            const monthStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
            const monthlyOrders = orders.filter(o => o.created_at?.startsWith(monthStr))
            result.push({
                month: monthStr,
                total: monthlyOrders.reduce((sum, o) => sum + (o.total || 0), 0),
                count: monthlyOrders.length
            })
        }
        return result
    } catch (e) { console.error('[getSalesByMonth]', e); return [] }
}

async function getPeakHours() {
    try {
        const orders = await getOrders()
        const hourStats = {}
        for (let i = 0; i < 24; i++) hourStats[i] = { count: 0, revenue: 0 }
        orders.forEach(order => {
            const hour = new Date(order.created_at).getHours()
            hourStats[hour].count++
            hourStats[hour].revenue += (order.total || 0)
        })
        return hourStats
    } catch (e) { console.error('[getPeakHours]', e); return {} }
}

// ============ ACTIVITY LOG ============
function addActivityLog(action, description, type = 'general') {
    try {
        const logs = safeGet('kiosco_activity_log', [])
        logs.unshift({ id: Date.now(), action, description, type, date: new Date().toISOString() })
        if (logs.length > 500) logs.pop()
        safeSet('kiosco_activity_log', logs)
        window.dispatchEvent(new Event('activityUpdated'))
    } catch (e) {}
}

function getActivityLog(limit = 100) {
    return safeGet('kiosco_activity_log', []).slice(0, limit)
}

function clearActivityLog() {
    safeSet('kiosco_activity_log', [])
}

// ============ TEMA Y LOGO ============
const DEFAULT_THEME = {
    primaryColor:   '#6366f1',
    secondaryColor: '#10b981',
    dangerColor:    '#ef4444',
    warningColor:   '#f59e0b',
    darkColor:      '#1e293b'
}

function getTheme() {
    const saved = safeGet('kiosco_theme', null)
    if (saved && saved.primaryColor && saved.secondaryColor) return saved
    return { ...DEFAULT_THEME }
}

function saveTheme(theme) {
    safeSet('kiosco_theme', theme)
    applyThemeToPage(theme)
    window.dispatchEvent(new Event('themeUpdated'))
}

function applyThemeToPage(theme) {
    try {
        const t = theme || DEFAULT_THEME
        const root = document.documentElement
        root.style.setProperty('--primary',       t.primaryColor)
        root.style.setProperty('--primary-dark',  t.primaryColor)
        root.style.setProperty('--primary-light', t.primaryColor + 'cc')
        root.style.setProperty('--success',       t.secondaryColor)
        root.style.setProperty('--danger',        t.dangerColor)
        root.style.setProperty('--warning',       t.warningColor)
        root.style.setProperty('--dark',          t.darkColor)
    } catch (e) { console.warn('[applyThemeToPage]', e) }
}

function getLogo()          { try { return localStorage.getItem('kiosco_logo') || null } catch (e) { return null } }
function saveLogo(logoData) { try { localStorage.setItem('kiosco_logo', logoData); window.dispatchEvent(new Event('logoUpdated')) } catch (e) {} }
function deleteLogo()       { safeRemove('kiosco_logo'); window.dispatchEvent(new Event('logoUpdated')) }

// ============ ADMIN ============
async function isAdmin(phone) {
    try {
        const settings = await getSettings()
        const adminPhone = settings.businessPhone || ''
        const cleanPhone = phone.replace(/\s+/g, '').replace(/\+/g, '')
        const cleanAdmin = adminPhone.replace(/\s+/g, '').replace(/\+/g, '')
        return cleanPhone === cleanAdmin
    } catch (e) { console.error('[isAdmin]', e); return false }
}

// ============ FACTURACIÓN ============
async function generateInvoice(order) {
    try {
        const settings = await getSettings()
        const { data: allOrders } = await db.from('orders').select('id')
        const invoiceNumber = `F001-${String((allOrders?.length || 0) + 1).padStart(8, '0')}`
        const subtotal = (order.total || 0) - (order.delivery_cost || 0)
        const invoice = {
            number:          invoiceNumber,
            orderId:         order.id,
            orderNumber:     order.order_number,
            customerName:    order.customer_name  || '',
            customerPhone:   order.customer_phone || '',
            date:            new Date().toISOString(),
            items:           order.items || [],
            subtotal:        subtotal,
            igv:             subtotal * 0.18,
            total:           order.total || 0,
            paymentMethod:   order.payment_method,
            deliveryAddress: order.delivery_address,
            businessName:    settings.businessName || 'Kiosco',
        }
        const invoiceHtml = generateInvoiceHTML(invoice)
        const blob = new Blob([invoiceHtml], { type: 'text/html' })
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = `factura_${invoiceNumber}.html`
        link.click()
        URL.revokeObjectURL(link.href)
        return invoice
    } catch (e) { console.error('[generateInvoice]', e); return null }
}

function generateInvoiceHTML(invoice) {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Factura - ${invoice.number}</title>
<style>body{font-family:Arial,sans-serif;margin:0;padding:20px}.invoice{max-width:800px;margin:0 auto;border:1px solid #ddd;padding:20px}.header{text-align:center;margin-bottom:20px}table{width:100%;border-collapse:collapse;margin-bottom:20px}th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#f0f0f0}.totals{text-align:right}.footer{text-align:center;margin-top:30px;font-size:12px;color:#666}</style>
</head><body><div class="invoice">
<div class="header"><h1>FACTURA ELECTRÓNICA</h1><p>${invoice.number}</p><p>${new Date(invoice.date).toLocaleString('es-PE')}</p></div>
<p><strong>${invoice.businessName}</strong></p>
<p><strong>Cliente:</strong> ${invoice.customerName} | <strong>Tel:</strong> ${invoice.customerPhone}</p>
<table><thead><tr><th>Cant.</th><th>Producto</th><th>Precio</th><th>Total</th></tr></thead><tbody>
${(invoice.items || []).map(item => `<tr><td>${item.quantity}</td><td>${item.name}</td><td>S/ ${Number(item.price).toFixed(2)}</td><td>S/ ${(Number(item.price) * item.quantity).toFixed(2)}</td></tr>`).join('')}
</tbody></table>
<div class="totals">
<p><strong>Subtotal:</strong> S/ ${Number(invoice.subtotal).toFixed(2)}</p>
<p><strong>IGV (18%):</strong> S/ ${Number(invoice.igv).toFixed(2)}</p>
<p><strong>Total:</strong> S/ ${Number(invoice.total).toFixed(2)}</p>
</div>
<div class="footer"><p>¡Gracias por tu compra!</p></div>
</div></body></html>`
}

// ============ ARRANCAR ============
initDB()    