const express = require('express');
const router = express.Router();
const pharmacyController = require('../controllers/pharmacyController');
const { auth, roleCheck } = require('../middleware/auth');

router.use(auth);
router.get('/medicines', roleCheck('ADMIN', 'DOCTOR', 'PHARMACIST'), pharmacyController.getMedicines);
router.post('/medicines', roleCheck('ADMIN', 'PHARMACIST'), pharmacyController.createMedicine);
router.get('/prescriptions', roleCheck('ADMIN', 'PHARMACIST'), pharmacyController.getPrescriptions);
router.post('/dispense', roleCheck('ADMIN', 'PHARMACIST'), pharmacyController.dispenseMedicine);

module.exports = router;
