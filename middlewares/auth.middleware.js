const jwt = require('jsonwebtoken');

function verificarToken(req, res, next){
    const authHeader = req.headers.authorization;
    if(!authHeader || !authHeader.startsWith('Bearer ')){
        return res.status(401).json({error:'Token no proporcionado o ingreso invalido.'});
    }

    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded; //Decodifica el {id, nombre, correo, rol} del usuario
        return next();
    }catch (error) {
        return res.status(401).json({error: 'Token invalido o expirado.'});
    }
}

function authorizeRoles(...rolesPermitidos){
    return (req, res, next) => {
        if(!req.user || !rolesPermitidos.includes(req.user.rol)){
            return res.status(403).json({error:'No tienes permisos para realizar esta acción.'});
        }
        return next();
    }
}

module.exports = {
    verificarToken,
    authorizeRoles
};