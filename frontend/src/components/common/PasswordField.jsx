import React, { useState } from 'react';

const PasswordField = ({ label, id, className = '', ...inputProps }) => {
  const [visible, setVisible] = useState(false);
  const inputId = id || inputProps.name;

  return (
    <div className={`password-field ${className}`}>
      {label && <label htmlFor={inputId}>{label}</label>}
      <div className="password-field-control">
        <input {...inputProps} id={inputId} type={visible ? 'text' : 'password'} />
        <button
          type="button"
          className="password-toggle"
          aria-label={visible ? `Hide ${label || 'password'}` : `Show ${label || 'password'}`}
          onClick={() => setVisible((value) => !value)}
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      <style>{`
        .password-field { display: grid; gap: 7px; }
        .password-field > label { color: #34484f; font-size: 13px; font-weight: 800; }
        .password-field-control { position: relative; display: flex; align-items: stretch; }
        .password-field-control input { min-width: 0; flex: 1; padding-right: 76px !important; }
        .password-toggle { position: absolute; top: 50%; right: 8px; transform: translateY(-50%); border: 0; border-radius: 6px; background: #eaf5f8; color: #006780; padding: 6px 9px; font: inherit; font-size: 12px; font-weight: 900; cursor: pointer; }
        .password-toggle:hover { background: #d7edf2; }
      `}</style>
    </div>
  );
};

export default PasswordField;
