const {
  BillItem,
  Medicine,
  Patient,
  PharmacyBill,
  Prescription,
  PrescriptionItem,
  User,
  Visit,
  sequelize
} = require('../models');
const { Op } = require('sequelize');

const patientName = (patient = {}) => [patient.firstName, patient.lastName].filter(Boolean).join(' ') || 'Unknown Patient';

exports.getMedicines = async (req, res) => {
  try {
    const medicines = await Medicine.findAll({
      where: { isActive: true },
      order: [['name', 'ASC']]
    });
    res.json({ success: true, data: medicines });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createMedicine = async (req, res) => {
  try {
    const { name, genericName, category, manufacturer, unitPrice = 0, currentStock = 0, reorderLevel = 10, expiryDate } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Medicine name is required' });
    if (Number(currentStock) < 0 || Number(reorderLevel) < 0 || Number(unitPrice) < 0) {
      return res.status(400).json({ success: false, message: 'Stock, reorder level, and price cannot be negative' });
    }

    const medicine = await Medicine.create({
      name: name.trim(),
      genericName: genericName?.trim() || null,
      category: category?.trim() || null,
      manufacturer: manufacturer?.trim() || null,
      unitPrice: Number(unitPrice) || 0,
      currentStock: Number(currentStock) || 0,
      reorderLevel: Number(reorderLevel) || 0,
      expiryDate: expiryDate || null,
      isActive: true
    });
    res.status(201).json({ success: true, data: medicine });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

exports.getPrescriptions = async (req, res) => {
  try {
    const where = req.query.status === 'all'
      ? {}
      : { status: { [Op.in]: ['PENDING', 'PARTIAL'] } };
    const prescriptions = await Prescription.findAll({
      where,
      include: [
        {
          model: Visit,
          include: [{ model: Patient, attributes: ['id', 'patientNo', 'firstName', 'lastName', 'phone', 'allergies'] }]
        },
        { model: User, as: 'doctor', attributes: ['id', 'firstName', 'lastName'] },
        { model: PrescriptionItem, include: [Medicine] }
      ],
      order: [['createdAt', 'ASC']]
    });

    res.json({
      success: true,
      data: prescriptions.map((prescription) => ({
        ...prescription.toJSON(),
        patientName: patientName(prescription.Visit?.Patient),
        patient: prescription.Visit?.Patient || null,
        items: prescription.PrescriptionItems || []
      }))
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.dispenseMedicine = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const { prescriptionId, pharmacistId, items = [] } = req.body;
    if (!prescriptionId) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'prescriptionId is required' });
    }

    const pharmacist = await User.findByPk(pharmacistId || req.user?.id, { transaction });
    if (!pharmacist) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Pharmacist not found' });
    }

    const prescription = await Prescription.findByPk(prescriptionId, {
      include: [
        { model: Visit, include: [Patient] },
        { model: PrescriptionItem, include: [Medicine] }
      ],
      transaction
    });

    if (!prescription) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Prescription not found' });
    }
    if (!['PENDING', 'PARTIAL'].includes(prescription.status)) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: `Prescription is already ${prescription.status}` });
    }

    const requested = new Map((Array.isArray(items) ? items : []).map((item) => [item.itemId, Number(item.quantity)]));
    const dispensedRows = [];

    for (const item of prescription.PrescriptionItems) {
      const remaining = item.quantity - item.quantityDispensed;
      const requestedQuantity = requested.has(item.id) ? requested.get(item.id) : remaining;
      const quantity = Math.min(remaining, Number.isInteger(requestedQuantity) ? requestedQuantity : 0);

      if (quantity < 0) throw new Error('Dispensed quantity cannot be negative');
      if (quantity === 0) continue;
      if (item.Medicine.currentStock < quantity) {
        throw new Error(`${item.Medicine.name} has only ${item.Medicine.currentStock} unit(s) in stock`);
      }

      await item.Medicine.decrement('currentStock', { by: quantity, transaction });
      await item.update({
        quantityDispensed: item.quantityDispensed + quantity,
        isDispensed: item.quantityDispensed + quantity >= item.quantity
      }, { transaction });
      dispensedRows.push({ item, medicine: item.Medicine, quantity });
    }

    if (dispensedRows.length === 0) {
      throw new Error('Enter a quantity to dispense');
    }

    const fullyDispensed = prescription.PrescriptionItems.every((item) => item.quantityDispensed >= item.quantity);
    await prescription.update({
      pharmacistId: pharmacist.id,
      status: fullyDispensed ? 'DISPENSED' : 'PARTIAL',
      dispensedAt: fullyDispensed ? new Date() : null
    }, { transaction });

    let bill = null;
    if (fullyDispensed) {
      const total = prescription.PrescriptionItems.reduce(
        (sum, item) => sum + Number(item.unitPrice || item.Medicine.unitPrice || 0) * item.quantity,
        0
      );
      const [createdBill, billCreated] = await PharmacyBill.findOrCreate({
        where: { visitId: prescription.visitId },
        defaults: {
          visitId: prescription.visitId,
          invoiceNo: `PH-${Date.now()}`,
          subtotal: total,
          totalAmount: total,
          balance: total,
          status: 'PENDING'
        },
        transaction
      });
      bill = createdBill;

      if (billCreated) {
        await BillItem.bulkCreate(
          prescription.PrescriptionItems.map((item) => ({
            billId: createdBill.id,
            description: `${item.Medicine.name} (${item.dosage})`,
            quantity: item.quantity,
            unitPrice: item.unitPrice || item.Medicine.unitPrice || 0,
            total: Number(item.unitPrice || item.Medicine.unitPrice || 0) * item.quantity
          })),
          { transaction }
        );
      }
    }

    await prescription.Visit.update({ status: fullyDispensed ? 'PAYMENT_PENDING' : 'WAITING_PHARMACY' }, { transaction });
    await transaction.commit();

    const responsePrescription = await Prescription.findByPk(prescription.id, {
      include: [
        { model: Visit, include: [Patient] },
        { model: PrescriptionItem, include: [Medicine] },
        { model: User, as: 'pharmacist', attributes: ['id', 'firstName', 'lastName'] }
      ]
    });

    res.json({ success: true, data: { prescription: responsePrescription, bill } });
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    res.status(400).json({ success: false, message: error.message });
  }
};
