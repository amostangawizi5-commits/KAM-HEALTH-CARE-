const {
  ConsultantAssessment,
  DoctorConsultation,
  Medicine,
  Patient,
  Prescription,
  PrescriptionItem,
  User,
  Visit
} = require('../models');
const { Op } = require('sequelize');

exports.getQueue = async (req, res) => {
  try {
    const visits = await Visit.findAll({
      where: {
        status: { [Op.in]: ['WAITING_DOCTOR', 'UNDER_DOCTOR', 'WAITING_DOCTOR_REVIEW'] }
      },
      include: [
        {
          model: Patient,
          attributes: [
            'id',
            'patientNo',
            'firstName',
            'lastName',
            'dateOfBirth',
            'gender',
            'phone',
            'allergies'
          ]
        },
        {
          model: ConsultantAssessment,
          include: [
            {
              model: User,
              as: 'consultant',
              attributes: ['id', 'firstName', 'lastName', 'specialization']
            }
          ]
        },
        {
          model: DoctorConsultation,
          include: [
            {
              model: User,
              as: 'doctor',
              attributes: ['id', 'firstName', 'lastName', 'specialization']
            }
          ]
        }
      ],
      order: [
        ['isEmergency', 'DESC'],
        ['visitDate', 'ASC']
      ]
    });

    res.json({ success: true, data: visits });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.startConsultation = async (req, res) => {
  try {
    const visit = await Visit.findByPk(req.params.visitId, { include: [Patient, ConsultantAssessment] });

    if (!visit) {
      return res.status(404).json({ success: false, message: 'Visit not found' });
    }

    if (!['WAITING_DOCTOR', 'UNDER_DOCTOR', 'WAITING_DOCTOR_REVIEW'].includes(visit.status)) {
      return res.status(400).json({
        success: false,
        message: `Visit cannot be opened by doctor from status ${visit.status}`
      });
    }

    await visit.update({ status: 'UNDER_DOCTOR' });
    res.json({ success: true, data: visit });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createConsultation = async (req, res) => {
  try {
    const {
      visitId,
      doctorId,
      diagnosis,
      observations,
      treatmentPlan,
      notes,
      decision = 'OTHER'
    } = req.body;

    if (!visitId) {
      return res.status(400).json({ success: false, message: 'visitId is required' });
    }

    if (!doctorId) {
      return res.status(400).json({ success: false, message: 'doctorId is required' });
    }

    const visit = await Visit.findByPk(visitId);

    if (!visit) {
      return res.status(404).json({ success: false, message: 'Visit not found' });
    }

    const consultationPayload = {
      visitId,
      doctorId,
      diagnosis: diagnosis || null,
      observations: observations || null,
      treatmentPlan: treatmentPlan || null,
      notes: notes || null,
      decision
    };

    const existingConsultation = await DoctorConsultation.findOne({ where: { visitId } });
    const consultation = existingConsultation
      ? await existingConsultation.update(consultationPayload)
      : await DoctorConsultation.create(consultationPayload);

    const nextStatus = {
      SEND_LAB: 'WAITING_LABORATORY',
      SEND_PHARMACY: 'WAITING_PHARMACY',
      DISCHARGE: 'COMPLETED',
      ADMIT: 'COMPLETED',
      REFER: 'COMPLETED',
      OTHER: 'UNDER_DOCTOR'
    }[decision] || 'UNDER_DOCTOR';

    await visit.update({ status: nextStatus });

    res.status(existingConsultation ? 200 : 201).json({
      success: true,
      data: {
        visit,
        consultation
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.createPrescription = async (req, res) => {
  const transaction = await require('../models').sequelize.transaction();

  try {
    const {
      visitId,
      doctorId,
      priority = 'NORMAL',
      notes,
      items = []
    } = req.body;

    if (!visitId) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'visitId is required' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'At least one prescription item is required' });
    }

    const visit = await Visit.findByPk(visitId, { transaction });
    if (!visit) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Visit not found' });
    }

    if (!['UNDER_DOCTOR', 'WAITING_PHARMACY', 'PRESCRIBED'].includes(visit.status)) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: `Prescription cannot be created from status ${visit.status}`
      });
    }

    const medicineIds = items.map((item) => item.medicineId).filter(Boolean);
    if (medicineIds.length !== items.length) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'Each item must include a medicineId' });
    }

    const medicines = await Medicine.findAll({
      where: { id: medicineIds, isActive: true },
      transaction
    });

    if (medicines.length !== new Set(medicineIds).size) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'One or more medicines are unavailable' });
    }

    const medicineById = new Map(medicines.map((medicine) => [medicine.id, medicine]));
    const normalizedItems = items.map((item) => {
      const quantity = Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error('Each prescription quantity must be a positive whole number');
      }
      if (!item.dosage?.trim() || !item.frequency?.trim() || !item.duration?.trim()) {
        throw new Error('Dosage, frequency, and duration are required for every item');
      }

      const medicine = medicineById.get(item.medicineId);
      return {
        medicineId: medicine.id,
        dosage: item.dosage.trim(),
        frequency: item.frequency.trim(),
        duration: item.duration.trim(),
        quantity,
        unitPrice: medicine.unitPrice,
        instructions: item.instructions?.trim() || null
      };
    });

    const doctor = await User.findByPk(doctorId || req.user?.id, { transaction });
    if (!doctor) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Doctor not found' });
    }

    const existingPrescription = await Prescription.findOne({
      where: { visitId, status: ['PENDING', 'PARTIAL'] },
      transaction
    });

    const prescription = existingPrescription || await Prescription.create({
      visitId,
      doctorId: doctor.id,
      priority,
      notes: notes?.trim() || null,
      status: 'PENDING'
    }, { transaction });

    if (existingPrescription) {
      await existingPrescription.update({ doctorId: doctor.id, priority, notes: notes?.trim() || null }, { transaction });
      await PrescriptionItem.destroy({ where: { prescriptionId: prescription.id }, transaction });
    }

    await PrescriptionItem.bulkCreate(
      normalizedItems.map((item) => ({ ...item, prescriptionId: prescription.id })),
      { transaction }
    );

    await visit.update({ status: 'WAITING_PHARMACY' }, { transaction });
    await transaction.commit();

    const createdPrescription = await Prescription.findByPk(prescription.id, {
      include: [
        { model: PrescriptionItem, include: [Medicine] },
        { model: Visit, include: [Patient] },
        { model: User, as: 'doctor', attributes: ['id', 'firstName', 'lastName', 'role'] }
      ]
    });

    res.status(existingPrescription ? 200 : 201).json({ success: true, data: createdPrescription });
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    res.status(400).json({ success: false, message: error.message });
  }
};
