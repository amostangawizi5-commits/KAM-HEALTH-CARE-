const express = require('express');
const router = express.Router();
const doctorController = require('../controllers/doctorController');
const { auth, roleCheck } = require('../middleware/auth');

router.use(auth);
router.get('/queue', roleCheck('ADMIN', 'DOCTOR'), doctorController.getQueue);
router.patch('/queue/:visitId/start', roleCheck('ADMIN', 'DOCTOR'), doctorController.startConsultation);
router.post('/consultation', roleCheck('ADMIN', 'DOCTOR'), doctorController.createConsultation);
router.post('/prescribe', roleCheck('ADMIN', 'DOCTOR'), doctorController.createPrescription);

module.exports = router;
