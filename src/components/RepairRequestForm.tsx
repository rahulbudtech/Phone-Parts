"use client";

import { useState, useEffect, useCallback } from "react";
import { ArrowRight, ChevronDown, Check, ArrowLeft, Loader2 } from "lucide-react";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

function IssueParamReader({ onIssueChange }: { onIssueChange: (issue: string) => void }) {
  const searchParams = useSearchParams();
  useEffect(() => {
    const issueParam = searchParams.get("issue");
    if (issueParam) {
      onIssueChange(issueParam);
      
      // Clean up the URL so a refresh doesn't auto-fill it again
      const url = new URL(window.location.href);
      url.searchParams.delete("issue");
      window.history.replaceState({}, "", url.toString());
    }
  }, [searchParams, onIssueChange]);
  return null;
}

function validateEmail(email: string): string {
  const trimmed = email.trim();
  if (!trimmed) return "Enter your email";
  const emailRegex = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;
  if (!emailRegex.test(trimmed)) {
    return "Enter a valid email address (e.g. name@example.com)";
  }
  return "";
}

function validatePhone(phone: string): string {
  const trimmed = phone.trim();
  if (!trimmed) return "Enter a phone number";

  if (!/^[\d\s+\-()]+$/.test(trimmed)) {
    return "Enter a valid phone number (digits only)";
  }

  const clean = trimmed.replace(/[\s\-()]/g, "");
  const digits = clean.replace(/\D/g, "");

  if (digits.length < 8) {
    return "Phone number is too short (min 8 digits)";
  }
  if (digits.length > 15) {
    return "Phone number cannot exceed 15 digits";
  }

  // International format starting with +
  if (clean.startsWith("+")) {
    if (clean.startsWith("+64")) {
      const after64 = clean.slice(3);
      if (!/^[2346798]\d{7,9}$/.test(after64)) {
        return "Enter a valid NZ phone number (e.g. +64 21 123 4567 or +64 3 242 0424)";
      }
    }
    return "";
  }

  // Standard NZ format starting with 0 (mobile 02X, landline 03/04/06/07/09, toll-free 0800/0508)
  if (clean.startsWith("0")) {
    if (!/^0(2\d{7,9}|[34679]\d{7}|800\d{6,7}|508\d{6,7})$/.test(clean)) {
      return "Enter a valid NZ phone number (e.g. 021 123 4567 or 03 242 0424)";
    }
    return "";
  }

  // NZ country code without +
  if (clean.startsWith("64")) {
    const after64 = clean.slice(2);
    if (!/^[2346798]\d{7,9}$/.test(after64)) {
      return "Enter a valid NZ phone number (e.g. +64 21 123 4567)";
    }
    return "";
  }

  // Local 7-8 digit NZ numbers
  if (/^[2-9]\d{6,7}$/.test(clean)) {
    return "";
  }

  return "Enter a valid NZ phone number (e.g. 021 123 4567 or 03 242 0424)";
}

export default function RepairRequestForm() {
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    brand: "",
    model: "",
    issue: "",
    description: "",
    name: "",
    email: "",
    phone: "",
  });
  const [errors, setErrors] = useState({
    brand: false,
    model: false,
    issue: false,
    description: false,
    name: false,
    email: "",
    phone: "",
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleIssueChange = useCallback((issue: string) => {
    setFormData((prev) => {
      if (prev.issue === issue) return prev;
      return { ...prev, issue };
    });
  }, []);

  const handleContinue = async () => {
    if (step === 1) {
      const newErrors = { ...errors };
      newErrors.brand = !formData.brand;
      newErrors.model = !formData.model.trim();
      newErrors.issue = !formData.issue;
      newErrors.description = formData.description.trim().length < 10;
      setErrors(newErrors);

      if (!newErrors.brand && !newErrors.model && !newErrors.issue && !newErrors.description) {
        setStep(2);
      }
    } else if (step === 2) {
      const emailErr = validateEmail(formData.email);
      const phoneErr = validatePhone(formData.phone);
      const nameErr = !formData.name.trim();

      const newErrors = {
        ...errors,
        name: nameErr,
        email: emailErr,
        phone: phoneErr,
      };
      setErrors(newErrors);

      if (!nameErr && !emailErr && !phoneErr) {
        setIsSubmitting(true);
        setSubmitError(null);
        try {
          let submitted = false;

          // 1. Try Next.js API route first (works on full Node.js / Vercel servers)
          try {
            const res = await fetch("/api/repair-request", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(formData),
            });

            if (res.ok) {
              submitted = true;
            }
          } catch (apiErr) {
            console.warn("Backend API route failed or unreachable:", apiErr);
          }

          // 2. If API route returned 404/failed (e.g. static hosting on Apache / cPanel), send directly to Google Sheet from browser
          if (!submitted) {
            const GOOGLE_SHEET_URL =
              "https://script.google.com/macros/s/AKfycbya2gsmclPwGFmYvv679VXF4iz-jz4H3ccIbgVGQysklWHlIRDcqcl1VyY0cp44pTaS/exec";

            const payload = {
              date: new Date().toLocaleString("en-NZ", {
                timeZone: "Pacific/Auckland",
                dateStyle: "medium",
                timeStyle: "short",
              }),
              brand: formData.brand.trim(),
              model: formData.model.trim(),
              issue: formData.issue.trim(),
              description: (formData.description || "").trim(),
              name: formData.name.trim(),
              email: formData.email.trim(),
              phone: formData.phone.trim(),
            };

            await fetch(GOOGLE_SHEET_URL, {
              method: "POST",
              mode: "no-cors",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify(payload),
            });
          }

          setStep(3);
        } catch (err: any) {
          setSubmitError(err.message || "Failed to save request. Please try again.");
        } finally {
          setIsSubmitting(false);
        }
      }
    }
  };

  const handleBack = () => {
    if (step > 1) setStep(step - 1);
  };

  if (step === 3) {
    return (
      <div className="bg-[#041424] w-full py-16">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-start md:items-center justify-between space-y-6 md:space-y-0">
          <div className="flex items-center space-x-6">
            <div className="w-16 h-16 rounded-full bg-[#007aff] text-white flex items-center justify-center shrink-0">
              <Check size={32} strokeWidth={2.5} />
            </div>
            
            <div className="flex flex-col">
              <p className="text-[#00aaff] font-bold text-xs tracking-widest uppercase mb-1">
                REQUEST READY
              </p>
              <h2 className="text-3xl font-bold text-white mb-1">
                Thanks, {formData.name}.
              </h2>
              <p className="text-gray-400 text-sm">
                A technician will contact you about your {formData.brand} repair.
              </p>
            </div>
          </div>
          
          <button 
            onClick={() => {
              setStep(1);
              setSubmitError(null);
              setFormData({
                brand: "",
                model: "",
                issue: "",
                description: "",
                name: "",
                email: "",
                phone: "",
              });
              setErrors({
                brand: false,
                model: false,
                issue: false,
                description: false,
                name: false,
                email: "",
                phone: "",
              });
            }}
            className="border border-gray-600 hover:border-gray-400 text-white font-medium text-sm py-3 px-6 rounded-md transition-colors"
          >
            Start another request
          </button>
        </div>
      </div>
    );
  }

  return (
    <div id="inquire" className="bg-[#041424] w-full py-12 relative">
      <Suspense fallback={null}>
        <IssueParamReader onIssueChange={handleIssueChange} />
      </Suspense>
      <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-12">
        
        {/* Left Column - Text Content */}
        <div className="lg:col-span-4 flex flex-col pt-8 lg:pt-[104px] text-center lg:text-left items-center lg:items-start">
          
          <h2 className="text-3xl md:text-4xl font-bold text-white leading-tight mb-4">
            Tell Us What’s Wrong <br className="hidden lg:block" /> We’ll Take It From There.
          </h2>
          <p className="text-gray-400 text-sm md:text-base leading-relaxed max-w-sm lg:max-w-none">
            Give us a quick description of the problem and our repair team can help identify the next step. 
          </p>
        </div>

        {/* Right Column - Form */}
        <div className="lg:col-span-8 flex flex-col w-full max-w-2xl lg:ml-auto">
          
          {/* Progress Steps */}
          <div className="flex items-start justify-between w-full mb-12 relative z-0">
            {/* Connecting lines */}
            <div className="absolute top-4 left-[16.66%] right-[16.66%] h-[1px] bg-[#1e344d] -z-10">
              <div 
                className="h-full bg-[#007aff] transition-all duration-300" 
                style={{ width: step === 1 ? '0%' : step === 2 ? '50%' : '100%' }}
              ></div>
            </div>
            
            {/* Step 1 */}
            <div className="flex-1 flex flex-col items-center text-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm mb-2 ${step >= 1 ? 'bg-[#007aff] text-white' : 'bg-[#1e344d] text-gray-300'}`}>
                {step > 1 ? <Check size={16} strokeWidth={3} /> : "1"}
              </div>
              <span className={`text-center text-xs font-medium ${step === 1 ? 'text-[#00aaff]' : 'text-white'}`}>Problem & details</span>
            </div>
            
            {/* Step 2 */}
            <div className="flex-1 flex flex-col items-center text-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm mb-2 ${step >= 2 ? 'bg-[#007aff] text-white' : 'bg-[#1e344d] text-gray-300'}`}>
                {step > 2 ? <Check size={16} strokeWidth={3} /> : "2"}
              </div>
              <span className={`text-center text-xs font-medium ${step === 2 ? 'text-[#00aaff]' : 'text-white'}`}>Contact info</span>
            </div>

            {/* Step 3 */}
            <div className="flex-1 flex flex-col items-center text-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-semibold text-sm mb-2 ${step >= 3 ? 'bg-[#007aff] text-white' : 'bg-[#1e344d] text-gray-300'}`}>
                3
              </div>
              <span className={`text-center text-xs font-medium ${step === 3 ? 'text-[#00aaff]' : 'text-white'}`}>Submit</span>
            </div>
          </div>

          {/* Form Fields */}
          <div className="space-y-6 w-full max-w-full overflow-hidden">
            
            {step === 1 && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Brand Select */}
                  <div className="flex flex-col space-y-2">
                    <label className="text-white text-sm font-medium">Device brand</label>
                    <div className="relative">
                      <select 
                        value={formData.brand}
                        onChange={(e) => {
                          setFormData({...formData, brand: e.target.value});
                          if (errors.brand) setErrors({...errors, brand: false});
                        }}
                        className={`w-full bg-white text-gray-700 text-base py-3 px-4 rounded-md appearance-none outline-none focus:ring-2 focus:ring-[#007aff] ${errors.brand ? 'border-2 border-[#00aaff]' : ''}`}
                      >
                        <option value="" disabled hidden>Select brand</option>
                        <option value="apple">Apple</option>
                        <option value="samsung">Samsung</option>
                        <option value="oppo">Oppo</option>
                        <option value="vivo">Vivo</option>
                        <option value="asus">Asus</option>
                        <option value="nokia">Nokia</option>
                        <option value="microsoft">Microsoft</option>
                        <option value="other">Other brand</option>
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 pointer-events-none" size={18} />
                    </div>
                    {errors.brand && <span className="text-[#00aaff] text-[13px] font-medium">Choose a device</span>}
                  </div>

                  {/* Problem Select */}
                  <div className="flex flex-col space-y-2">
                    <label className="text-white text-sm font-medium">Problem</label>
                    <div className="relative">
                      <select 
                        value={formData.issue}
                        onChange={(e) => {
                          setFormData({...formData, issue: e.target.value});
                          if (errors.issue) setErrors({...errors, issue: false});
                        }}
                        className={`w-full bg-white text-gray-700 text-base py-3 px-4 rounded-md appearance-none outline-none focus:ring-2 focus:ring-[#007aff] ${errors.issue ? 'border-2 border-[#00aaff]' : ''}`}
                      >
                        <option value="" disabled hidden>Select problem</option>
                        <option value="Screen Replacement">Screen Replacement</option>
                        <option value="Battery Replacement">Battery Replacement</option>
                        <option value="Charging Repairs">Charging Repairs</option>
                        <option value="Water & Liqud Damage">Water & Liqud Damage</option>
                        <option value="Software Issues">Software Issues</option>
                        <option value="Camera & Audio Repairs">Camera & Audio Repairs</option>
                        <option value="Other Hardware Repairs">Other Hardware Repairs</option>
                        <option value="Data & Device Support">Data & Device Support</option>
                        <option value="other">Other issue</option>
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 pointer-events-none" size={18} />
                    </div>
                    {errors.issue && <span className="text-[#00aaff] text-[13px] font-medium">Choose a problem</span>}
                  </div>
                </div>

                {/* Mobile Model Input */}
                <div className="flex flex-col space-y-2">
                  <label className="text-white text-sm font-medium">Mobile model</label>
                  <input 
                    type="text"
                    value={formData.model}
                    onChange={(e) => {
                      setFormData({...formData, model: e.target.value});
                      if (errors.model) setErrors({...errors, model: false});
                    }}
                    className={`w-full bg-white text-gray-700 text-base py-3 px-4 rounded-md outline-none focus:ring-2 focus:ring-[#007aff] ${errors.model ? 'border-2 border-[#00aaff]' : ''}`}
                    placeholder="E.g., iPhone 13 Pro, Galaxy S21"
                  />
                  {errors.model && <span className="text-[#00aaff] text-[13px] font-medium">Enter your mobile model</span>}
                </div>

                {/* Textarea */}
                <div className="flex flex-col space-y-2">
                  <label className="text-white text-sm font-medium">What happened?</label>
                  <textarea 
                    value={formData.description}
                    onChange={(e) => {
                      setFormData({...formData, description: e.target.value});
                      if (errors.description && e.target.value.trim().length >= 10) setErrors({...errors, description: false});
                    }}
                    className={`w-full bg-white text-gray-700 text-base py-3 px-4 rounded-md outline-none focus:ring-2 focus:ring-[#007aff] min-h-[120px] resize-y ${errors.description ? 'border-2 border-[#00aaff]' : ''}`}
                    placeholder="Tell us what's wrong with your device"
                  ></textarea>
                  {errors.description && <span className="text-[#00aaff] text-[13px] font-medium">Add at least 10 characters</span>}
                </div>
              </>
            )}

            {step === 2 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col space-y-2">
                  <label className="text-white text-sm font-medium">Name</label>
                  <input 
                    type="text" 
                    value={formData.name}
                    onChange={(e) => {
                      setFormData({...formData, name: e.target.value});
                      if (errors.name && e.target.value.trim()) setErrors({...errors, name: false});
                    }}
                    placeholder="Your name" 
                    className={`w-full bg-white text-gray-700 text-base py-3 px-4 rounded-md outline-none focus:ring-2 focus:ring-[#007aff] ${errors.name ? 'border-2 border-[#00aaff]' : ''}`} 
                  />
                  {errors.name && <span className="text-[#00aaff] text-[13px] font-medium">Enter your name</span>}
                </div>
                <div className="flex flex-col space-y-2">
                  <label className="text-white text-sm font-medium">Email</label>
                  <input 
                    type="email" 
                    value={formData.email}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData({ ...formData, email: val });
                      if (errors.email) {
                        setErrors((prev) => ({ ...prev, email: validateEmail(val) }));
                      }
                    }}
                    placeholder="you@example.com" 
                    className={`w-full bg-white text-gray-700 text-base py-3 px-4 rounded-md outline-none focus:ring-2 focus:ring-[#007aff] ${errors.email ? 'border-2 border-[#00aaff]' : ''}`} 
                  />
                  {errors.email && <span className="text-[#00aaff] text-[13px] font-medium">{errors.email}</span>}
                </div>
                <div className="flex flex-col space-y-2">
                  <label className="text-white text-sm font-medium">Phone</label>
                  <input 
                    type="tel" 
                    value={formData.phone}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData({ ...formData, phone: val });
                      if (errors.phone) {
                        setErrors((prev) => ({ ...prev, phone: validatePhone(val) }));
                      }
                    }}
                    placeholder="E.g. 021 123 4567 or 03 242 0424" 
                    className={`w-full bg-white text-gray-700 text-base py-3 px-4 rounded-md outline-none focus:ring-2 focus:ring-[#007aff] ${errors.phone ? 'border-2 border-[#00aaff]' : ''}`} 
                  />
                  {errors.phone && <span className="text-[#00aaff] text-[13px] font-medium">{errors.phone}</span>}
                </div>
              </div>
            )}

            {submitError && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm p-3 rounded-md">
                {submitError}
              </div>
            )}

            {/* Submit / Navigation Buttons */}
            <div className="flex justify-between items-center pt-2">
              {step > 1 ? (
                <button 
                  onClick={handleBack}
                  disabled={isSubmitting}
                  className="text-white hover:text-gray-300 disabled:opacity-50 font-medium text-sm flex items-center space-x-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowLeft size={16} />
                  <span>Back</span>
                </button>
              ) : (
                <div></div>
              )}
              
              <button 
                onClick={handleContinue}
                disabled={isSubmitting}
                className="bg-[#007aff] hover:bg-blue-600 disabled:bg-[#007aff]/60 text-white font-medium text-sm py-2.5 px-6 rounded-md flex items-center space-x-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <span>{step === 2 ? "Submit Request" : "Continue"}</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </div>
          </div>
          
        </div>
      </div>
    </div>
  );
}
