function validarCorreo(correo) {
    if (typeof correo !== 'string') return false;
    const limpio = correo.trim().toLowerCase();
    if (!limpio || !limpio.length >150) return false;
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return regex.test(limpio);
}

function validarFormatoOtp(codigo) {
    return typeof codigo === 'string' && /^\d{6}$/.test(codigo.trim());
}

module.exports = {
    validarCorreo,
    validarFormatoOtp
};