import React, { useEffect, useMemo, useState } from 'react';
import AppShell from '../components/common/AppShell';
import { useAuth } from '../hooks/useAuth';
import { pharmacyService } from '../services/api';

const sidebarItems = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'prescriptions', label: 'Prescriptions' },
  { id: 'dispensing', label: 'Dispensing' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'tracking', label: 'Patient Tracking' },
];

const emptyMedicine = { name: '', genericName: '', category: '', manufacturer: '', unitPrice: '', currentStock: '', reorderLevel: '10', expiryDate: '' };

const patientName = (prescription) => prescription.patientName || [
  prescription.patient?.firstName,
  prescription.patient?.lastName,
].filter(Boolean).join(' ') || 'Unknown patient';

const PharmacyDashboard = () => {
  const { user } = useAuth();
  const [activeSection, setActiveSection] = useState('dashboard');
  const [prescriptions, setPrescriptions] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [selectedPrescription, setSelectedPrescription] = useState(null);
  const [dispenseQuantities, setDispenseQuantities] = useState({});
  const [newMedicine, setNewMedicine] = useState(emptyMedicine);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [prescriptionResponse, medicineResponse] = await Promise.all([
        pharmacyService.getPrescriptions({ status: 'all' }),
        pharmacyService.getMedicines(),
      ]);
      setPrescriptions(prescriptionResponse.data.data || []);
      setInventory(medicineResponse.data.data || []);
    } catch (loadError) {
      setError(loadError?.response?.data?.message || 'Unable to load pharmacy data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const pendingPrescriptions = useMemo(
    () => prescriptions.filter((item) => ['PENDING', 'PARTIAL'].includes(item.status)),
    [prescriptions]
  );
  const dispensedPrescriptions = useMemo(
    () => prescriptions.filter((item) => item.status === 'DISPENSED'),
    [prescriptions]
  );
  const lowStockItems = useMemo(
    () => inventory.filter((item) => Number(item.currentStock) <= Number(item.reorderLevel)),
    [inventory]
  );
  const totalInventory = useMemo(
    () => inventory.reduce((total, item) => total + Number(item.currentStock || 0), 0),
    [inventory]
  );

  const handleAcceptPrescription = (prescription) => {
    setSelectedPrescription(prescription);
    setDispenseQuantities(Object.fromEntries(
      (prescription.items || []).map((item) => [item.id, Math.max(Number(item.quantity) - Number(item.quantityDispensed || 0), 0)])
    ));
    setActiveSection('dispensing');
  };

  const handleDispense = async (event) => {
    event.preventDefault();
    if (!selectedPrescription) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const items = Object.entries(dispenseQuantities).map(([itemId, quantity]) => ({ itemId, quantity: Number(quantity) }));
      const response = await pharmacyService.dispense({
        prescriptionId: selectedPrescription.id,
        pharmacistId: user?.id,
        items,
      });
      const bill = response.data.data?.bill;
      setNotice(bill
        ? `Dispensed successfully. Invoice ${bill.invoiceNo} is ready for cashier payment.`
        : 'Partial dispensing recorded. The remaining items are still waiting at Pharmacy.');
      setSelectedPrescription(null);
      setDispenseQuantities({});
      await loadData();
      setActiveSection('tracking');
    } catch (saveError) {
      setError(saveError?.response?.data?.message || 'Unable to dispense this prescription.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMedicine = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await pharmacyService.addMedicine({
        ...newMedicine,
        unitPrice: Number(newMedicine.unitPrice || 0),
        currentStock: Number(newMedicine.currentStock || 0),
        reorderLevel: Number(newMedicine.reorderLevel || 0),
      });
      setNewMedicine(emptyMedicine);
      setNotice('Medicine added to the live pharmacy inventory.');
      await loadData();
    } catch (saveError) {
      setError(saveError?.response?.data?.message || 'Unable to add medicine.');
    } finally {
      setSaving(false);
    }
  };

  const renderDashboard = () => (
    <>
      <section className="pharmacy-hero"><div><span>Pharmacy management</span><h1>Dispensing and stock control</h1><p>Receive prescriptions from the doctor, verify stock, dispense safely, and create the billing handoff for cashier.</p></div><button type="button" onClick={() => setActiveSection('prescriptions')}>Open prescriptions</button></section>
      <section className="pharmacy-stat-grid"><article><span>Waiting prescriptions</span><strong>{pendingPrescriptions.length}</strong></article><article><span>Dispensed prescriptions</span><strong>{dispensedPrescriptions.length}</strong></article><article><span>Low-stock medicines</span><strong>{lowStockItems.length}</strong></article><article><span>Units in stock</span><strong>{totalInventory}</strong></article></section>
    </>
  );

  const renderPrescriptions = () => (
    <section className="pharmacy-panel"><div className="pharmacy-panel-title"><div><span>Doctor handoff</span><h2>Waiting prescriptions</h2></div><button type="button" className="secondary-action" onClick={loadData}>Refresh</button></div>
      {pendingPrescriptions.length === 0 ? <div className="pharmacy-empty-state"><strong>No prescriptions are waiting.</strong><span>New prescriptions sent by doctors will appear here.</span></div> : <div className="pharmacy-card-grid">{pendingPrescriptions.map((prescription) => <article key={prescription.id}><small>{prescription.status} · {new Date(prescription.createdAt).toLocaleString()}</small><strong>{patientName(prescription)}</strong><span>Doctor: {[prescription.doctor?.firstName, prescription.doctor?.lastName].filter(Boolean).join(' ') || 'Unknown'}</span><ul className="medicine-list">{(prescription.items || []).map((item) => <li key={item.id}>{item.Medicine?.name || 'Medicine'} · {item.quantity} unit(s) · {item.dosage} · {item.frequency}</li>)}</ul><button type="button" className="primary-action" onClick={() => handleAcceptPrescription(prescription)}>Open for dispensing</button></article>)}</div>}
    </section>
  );

  const renderDispensing = () => (
    <section className="pharmacy-panel"><div className="pharmacy-panel-title"><div><span>Stock issue</span><h2>Dispense medicine</h2></div></div>
      {!selectedPrescription ? <div className="pharmacy-empty-state"><strong>Select a prescription first.</strong><button type="button" onClick={() => setActiveSection('prescriptions')}>Open prescriptions</button></div> : <form onSubmit={handleDispense}><div className="patient-banner"><strong>{patientName(selectedPrescription)}</strong><span>{selectedPrescription.patient?.patientNo || 'Patient record'} · {selectedPrescription.patient?.allergies || 'No allergies recorded'}</span></div><div className="dispense-list">{(selectedPrescription.items || []).map((item) => { const medicine = item.Medicine || {}; const remaining = Number(item.quantity) - Number(item.quantityDispensed || 0); return <label key={item.id}><span><strong>{medicine.name}</strong><small>{item.dosage} · {item.frequency} · {item.duration} · {medicine.currentStock} in stock</small></span><input type="number" min="0" max={remaining} value={dispenseQuantities[item.id] ?? remaining} onChange={(event) => setDispenseQuantities((prev) => ({ ...prev, [item.id]: event.target.value }))} /></label>; })}</div><div className="pharmacy-actions"><button type="submit" className="primary-action" disabled={saving}>{saving ? 'Saving...' : 'Confirm dispensing'}</button><button type="button" className="secondary-action" onClick={() => setSelectedPrescription(null)}>Cancel</button></div></form>}
    </section>
  );

  const renderInventory = () => (
    <section className="pharmacy-panel"><div className="pharmacy-panel-title"><div><span>Medicine store</span><h2>Live inventory</h2></div><button type="button" className="secondary-action" onClick={loadData}>Refresh</button></div><form className="pharmacy-form-grid" onSubmit={handleAddMedicine}>{[['name', 'Medicine name', 'text', true], ['genericName', 'Generic name', 'text', false], ['category', 'Category', 'text', false], ['manufacturer', 'Manufacturer', 'text', false], ['unitPrice', 'Unit price', 'number', true], ['currentStock', 'Opening stock', 'number', true], ['reorderLevel', 'Reorder level', 'number', true], ['expiryDate', 'Expiry date', 'date', false]].map(([field, label, type, required]) => <label key={field}>{label}<input type={type} min={type === 'number' ? '0' : undefined} value={newMedicine[field]} required={required} onChange={(event) => setNewMedicine((prev) => ({ ...prev, [field]: event.target.value }))} /></label>)}<div className="pharmacy-actions wide"><button type="submit" className="primary-action" disabled={saving}>{saving ? 'Saving...' : 'Add medicine'}</button></div></form>{inventory.length === 0 ? <div className="pharmacy-empty-state"><strong>Inventory is empty.</strong><span>Add the medicines stocked by this facility.</span></div> : <div className="inventory-list">{inventory.map((medicine) => <article key={medicine.id} className={Number(medicine.currentStock) <= Number(medicine.reorderLevel) ? 'low-stock' : ''}><strong>{medicine.name}</strong><span>{medicine.genericName || medicine.category || 'Medicine'} · {medicine.currentStock} units</span><small>{medicine.expiryDate ? `Expires ${medicine.expiryDate}` : 'No expiry date recorded'} · Reorder at {medicine.reorderLevel}</small></article>)}</div>}</section>
  );

  const renderTracking = () => (
    <section className="pharmacy-panel"><div className="pharmacy-panel-title"><div><span>Workflow handoff</span><h2>Patient tracking</h2></div></div>{dispensedPrescriptions.length === 0 ? <div className="pharmacy-empty-state"><strong>No completed dispensing records yet.</strong><span>Dispensed patients and their cashier invoices will appear here.</span></div> : <div className="pharmacy-card-grid">{dispensedPrescriptions.map((prescription) => <article key={prescription.id}><small>DISPENSED · {new Date(prescription.dispensedAt || prescription.updatedAt).toLocaleString()}</small><strong>{patientName(prescription)}</strong><span>Ready for cashier billing</span><span>{(prescription.items || []).map((item) => item.Medicine?.name).filter(Boolean).join(', ')}</span></article>)}</div>}</section>
  );

  const content = { dashboard: renderDashboard, prescriptions: renderPrescriptions, dispensing: renderDispensing, inventory: renderInventory, tracking: renderTracking };

  return <AppShell title="Pharmacy Desk" subtitle="Medicine Dispensing" headerVariant="ministry" bannerTitle="MINISTRY OF HEALTH" bannerSubtitle="KAZIMILICARE PHARMACY"><div className="pharmacy-shell"><aside className="pharmacy-sidebar" aria-label="Pharmacy sidebar"><div className="pharmacy-sidebar-heading"><span>KazimiliCare</span><strong>Pharmacy</strong></div><nav>{sidebarItems.map((item) => <button type="button" key={item.id} className={activeSection === item.id ? 'active' : ''} onClick={() => setActiveSection(item.id)}>{item.label}{item.id === 'prescriptions' && pendingPrescriptions.length > 0 ? <b>{pendingPrescriptions.length}</b> : null}</button>)}</nav></aside><main className="pharmacy-content">{error && <div className="alert alert-danger" role="alert">{error}</div>}{notice && <div className="alert alert-success" role="status">{notice}</div>}{loading ? <div className="pharmacy-loading">Loading live pharmacy data...</div> : content[activeSection]()}</main></div><style>{`
    .pharmacy-shell{min-height:calc(100vh - 118px);background:#f1f4f5;display:grid;grid-template-columns:240px minmax(0,1fr);align-items:start}.pharmacy-sidebar{position:sticky;top:76px;min-height:calc(100vh - 76px);background:#fff;border-right:1px solid #dce6ea;padding:18px 14px}.pharmacy-sidebar-heading{padding:0 8px 14px;border-bottom:1px solid #e2eaee;margin-bottom:14px}.pharmacy-sidebar-heading span,.pharmacy-hero span,.pharmacy-panel-title span{display:block;color:#006780;font-size:12px;font-weight:900;text-transform:uppercase;letter-spacing:.06em}.pharmacy-sidebar-heading strong{display:block;margin-top:2px;color:#172126;font-size:18px}.pharmacy-sidebar nav{display:grid;gap:8px}.pharmacy-sidebar button{width:100%;min-height:42px;border:1px solid #dce6ea;border-radius:8px;background:#f8fbfc;color:#21333a;padding:10px 12px;text-align:left;font:inherit;font-size:14px;font-weight:800;cursor:pointer;display:flex;justify-content:space-between;align-items:center}.pharmacy-sidebar button:hover,.pharmacy-sidebar button.active{border-color:#006780;background:#eaf5f8;color:#004f62}.pharmacy-sidebar b{min-width:22px;border-radius:20px;padding:2px 6px;background:#d9534f;color:#fff;text-align:center;font-size:11px}.pharmacy-content{width:100%;max-width:1180px;margin:0 auto;padding:24px;display:grid;gap:18px}.pharmacy-hero,.pharmacy-panel,.pharmacy-stat-grid article{border:1px solid #dce6ea;border-radius:8px;background:#fff}.pharmacy-hero{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:24px}.pharmacy-hero h1{margin:6px 0;color:#172126;font-size:clamp(26px,4vw,38px)}.pharmacy-hero p{margin:0;color:#5c6d74;max-width:700px;line-height:1.55}.pharmacy-stat-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.pharmacy-stat-grid article{min-height:118px;padding:16px;display:grid;align-content:space-between;border-top:4px solid #006780}.pharmacy-stat-grid span{color:#65747a;font-size:13px}.pharmacy-stat-grid strong{color:#15252c;font-size:32px}.pharmacy-panel{padding:20px}.pharmacy-panel-title{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:16px}.pharmacy-panel-title h2{margin:4px 0 0;color:#172126;font-size:22px}.pharmacy-card-grid,.inventory-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px}.pharmacy-card-grid article,.inventory-list article{border:1px solid #e2eaee;border-radius:8px;background:#f9fbfc;padding:14px;display:grid;gap:8px}.pharmacy-card-grid strong,.inventory-list strong{color:#172126}.pharmacy-card-grid small,.pharmacy-card-grid span,.inventory-list span,.inventory-list small{color:#65747a;font-size:13px;line-height:1.4}.medicine-list{margin:0;padding-left:18px;color:#36545e;font-size:13px}.medicine-list li+li{margin-top:5px}.pharmacy-form-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:18px}.pharmacy-form-grid label{display:grid;gap:7px;color:#34484f;font-size:13px;font-weight:900}.pharmacy-form-grid input,.dispense-list input{width:100%;border:1px solid #cfdde2;border-radius:8px;padding:10px 12px;font:inherit;outline:none}.pharmacy-form-grid input:focus,.dispense-list input:focus{border-color:#006780;box-shadow:0 0 0 3px rgba(0,103,128,.12)}.wide{grid-column:1/-1}.pharmacy-actions{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap}.primary-action,.secondary-action,.pharmacy-hero button,.pharmacy-empty-state button{min-height:42px;border-radius:8px;padding:0 16px;font:inherit;font-size:14px;font-weight:900;cursor:pointer}.primary-action,.pharmacy-hero button,.pharmacy-empty-state button{border:0;background:#006780;color:#fff}.secondary-action{border:1px solid #b9cbd1;background:#fff;color:#36545e}.primary-action:disabled{opacity:.55;cursor:wait}.patient-banner{display:grid;gap:4px;padding:14px;background:#eaf5f8;border:1px solid #cbe5ec;border-radius:8px;margin-bottom:16px}.patient-banner span{color:#4b6871;font-size:13px}.dispense-list{display:grid;gap:10px;margin-bottom:18px}.dispense-list label{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:13px;border:1px solid #e2eaee;border-radius:8px}.dispense-list label span{display:grid;gap:4px}.dispense-list small{color:#65747a;font-size:13px}.dispense-list input{max-width:120px}.inventory-list article.low-stock{border-color:#e1b54c;background:#fffaf0}.pharmacy-empty-state,.pharmacy-loading{min-height:180px;display:grid;place-items:center;align-content:center;gap:9px;color:#65747a;text-align:center}.pharmacy-empty-state strong{color:#263e46}.pharmacy-loading{min-height:360px}@media(max-width:980px){.pharmacy-shell{grid-template-columns:1fr}.pharmacy-sidebar{position:static;min-height:auto;border-right:0;border-bottom:1px solid #dce6ea}.pharmacy-sidebar nav{grid-template-columns:repeat(2,minmax(0,1fr))}.pharmacy-stat-grid,.pharmacy-form-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:640px){.pharmacy-content{padding:16px}.pharmacy-sidebar nav,.pharmacy-stat-grid,.pharmacy-form-grid{grid-template-columns:1fr}.pharmacy-hero,.pharmacy-panel-title{align-items:flex-start;flex-direction:column}.dispense-list label{align-items:flex-start;flex-direction:column}.dispense-list input{max-width:none}}
  `}</style></AppShell>;
};

export default PharmacyDashboard;
