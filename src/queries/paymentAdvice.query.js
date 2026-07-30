export function getPaymentAdviceQuery(documentNumber) {
//   const safeDocumentNumber = String(documentNumber).replace(/'/g, "''");
  return `
        select hr.iDate,
        details.sEMail as debitEmail,
        details.sBankAccountName as debitBankAccountName,
        details.sBankAccountNumber as debitBankAccountNumber,
        details.sIFSCCode as debitIFSCCode,
        acc1.sName as debitName,
        extra.sNarration,
        extra.FileSerialNumber,
        extra.sRemarks,
        details1.sEMail as creditEmail,
        details1.sBankAccountName as creditBankAccountName,
        details1.sBankAccountNumber as creditBankAccountNumber,
        details1.sIFSCCode as creditIFSCCode,
        acc.sName as creditName,
        acc.iAccountType as creditAccountType,
        dr.mAmount1,
        extradr.TransactionRemarks
        from tCore_Header_0 Hr
        join tCore_Data_0 dr on dr.iHeaderId = hr.iHeaderId
        join tCore_HeaderData4865_0 extra on dr.iHeaderId = extra.iHeaderId
        join tCore_Data4865_0 extradr on extradr.iBodyId = dr.iBodyId
        join mCore_Account acc on acc.iMasterId = dr.iCode
        join mCore_Account acc1 on acc1.iMasterId = dr.iBookNo
        join muCore_Account_Details details on details.iMasterId = dr.iBookNo
        join muCore_Account_Details details1 on details1.iMasterId = dr.iCode
        where iVoucherType = 4865 and sVoucherNo = '${documentNumber}'`;
}
